const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');

// GET all employees for the active company
router.get('/', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const forceRefresh = req.query.refresh === 'true';

    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      const emp = await db.getEmployeeById(req.user.id);
      if (emp && emp.petty_cash_account_id) {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(cid, emp.petty_cash_account_id, forceRefresh);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeZohoBalance(emp.id, liveBal);
          }
        } catch {}
      }
      const updated = await db.getEmployeeById(req.user.id);
      const { password, ...safe } = updated || req.user;
      return res.json({ success: true, employees: [safe] });
    }

    const rawEmployees = await db.getRawEmployees(cid);

    const syncTasks = rawEmployees
      .filter(emp => emp.petty_cash_account_id)
      .map(async emp => {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(cid, emp.petty_cash_account_id, forceRefresh);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeZohoBalance(emp.id, liveBal);
          }
        } catch {}
      });

    if (syncTasks.length > 0) {
      await Promise.allSettled(syncTasks);
    }

    const enrichedEmployees = await db.getEmployees(cid);
    const safeEmployees = enrichedEmployees.map(e => {
      const { password, ...safe } = e;
      return safe;
    });
    res.json({ success: true, employees: safeEmployees });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET single employee by ID (scoped to active company)
router.get('/:id', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && req.user.id !== req.params.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only view your own details.' });
    }
    const employee = await db.getEmployeeById(req.params.id);
    if (!employee || (!req.user?.is_super_admin && employee.company_id !== cid)) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }
    if (employee.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(employee.company_id || cid, employee.petty_cash_account_id, req.query.refresh === 'true');
        if (typeof liveBal === 'number') {
          await db.updateEmployeeZohoBalance(employee.id, liveBal);
        }
      } catch {}
    }
    const refreshed = await db.getEmployeeById(req.params.id);
    const { password, ...safe } = refreshed || employee;
    res.json({ success: true, employee: safe });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST create employee in active company (Admin / Super Admin only)
router.post('/', async (req, res) => {
  try {
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }

    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const {
      name,
      email,
      employee_code,
      password,
      role = 'employee',
      initial_float = 0,
      department = 'Operations',
      default_project_id = null,
      petty_cash_account_id = null
    } = req.body;

    if (!name || !email || !employee_code) {
      return res.status(400).json({ success: false, error: 'Name, email, and employee code are required' });
    }

    // Enforce strictly 1 company per user (unique email globally)
    const existingByEmail = await db.getEmployeeByLogin(email);
    if (existingByEmail) {
      return res.status(400).json({
        success: false,
        error: `A staff account with email "${email}" already exists.`
      });
    }

    const newEmp = {
      id: 'emp-' + uuidv4().substring(0, 8),
      company_id: cid,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      employee_code: employee_code.trim().toUpperCase(),
      password: password || (role === 'admin' ? 'admin123' : 'emp123'),
      role,
      is_super_admin: false,
      initial_float: parseFloat(initial_float) || 0,
      zoho_balance: parseFloat(initial_float) || 0,
      current_balance: parseFloat(initial_float) || 0,
      department,
      default_project_id,
      default_project_name: null,
      petty_cash_account_id: petty_cash_account_id || null,
      petty_cash_account_name: null,
      is_active: true
    };

    if (default_project_id) {
      const allProjects = await db.getZohoProjects(cid);
      const matched = allProjects.find(p => String(p.project_id) === String(default_project_id));
      newEmp.default_project_name = matched ? matched.project_name : null;
    }

    if (petty_cash_account_id) {
      const targetAccId = String(petty_cash_account_id);
      const allAccounts = await db.getZohoAccounts(cid);
      let matchedAcc = allAccounts.find(a => String(a.account_id) === targetAccId);
      if (!matchedAcc) {
        try {
          const liveAccRes = await zohoBooksService.makeApiRequest(cid, `/chartofaccounts/${targetAccId}`, 'GET');
          if (liveAccRes && liveAccRes.chart_of_account) {
            const acc = liveAccRes.chart_of_account;
            matchedAcc = {
              company_id: cid,
              account_id: String(acc.account_id),
              account_name: acc.account_name,
              account_code: acc.account_code || '',
              account_type: acc.account_type,
              current_balance: parseFloat(acc.closing_balance || 0)
            };
            await db.setZohoAccounts([...allAccounts, matchedAcc], cid);
          }
        } catch {}
      }

      if (matchedAcc) {
        newEmp.petty_cash_account_id = matchedAcc.account_id;
        newEmp.petty_cash_account_name = matchedAcc.account_name;
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(cid, matchedAcc.account_id, true);
          const bal = typeof liveBal === 'number' ? liveBal : (matchedAcc.current_balance || 0);
          newEmp.initial_float = bal;
          newEmp.zoho_balance = bal;
          newEmp.current_balance = bal;
        } catch {
          newEmp.zoho_balance = matchedAcc.current_balance || 0;
          newEmp.current_balance = newEmp.zoho_balance;
        }
      }
    }

    const saved = await db.saveEmployee(newEmp);
    const { password: _pw, ...safe } = saved;
    res.status(201).json({ success: true, employee: safe });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT update employee
router.put('/:id', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && req.user.id !== req.params.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only update your own details.' });
    }
    const existing = await db.getEmployeeById(req.params.id);
    if (!existing || (!req.user?.is_super_admin && existing.company_id !== cid)) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const empCid = existing.company_id || cid;
    const updates = { ...req.body };
    // Never allow non-super-admins to reassign company_id or elevate is_super_admin
    if (!req.user?.is_super_admin) {
      delete updates.company_id;
      delete updates.is_super_admin;
    }

    if (updates.default_project_id !== undefined) {
      if (updates.default_project_id) {
        const allProjects = await db.getZohoProjects(empCid);
        const matched = allProjects.find(p => String(p.project_id) === String(updates.default_project_id));
        updates.default_project_name = matched ? matched.project_name : null;
      } else {
        updates.default_project_name = null;
      }
    }

    if (updates.petty_cash_account_id) {
      const targetAccId = String(updates.petty_cash_account_id);
      const allAccounts = await db.getZohoAccounts(empCid);
      let matchedAcc = allAccounts.find(a => String(a.account_id) === targetAccId);
      if (!matchedAcc) {
        try {
          const liveAccRes = await zohoBooksService.makeApiRequest(empCid, `/chartofaccounts/${targetAccId}`, 'GET');
          if (liveAccRes && liveAccRes.chart_of_account) {
            const acc = liveAccRes.chart_of_account;
            matchedAcc = {
              company_id: empCid,
              account_id: String(acc.account_id),
              account_name: acc.account_name,
              account_code: acc.account_code || '',
              account_type: acc.account_type,
              current_balance: parseFloat(acc.closing_balance || 0)
            };
            await db.setZohoAccounts([...allAccounts, matchedAcc], empCid);
          }
        } catch {}
      }

      if (matchedAcc) {
        updates.petty_cash_account_name = matchedAcc.account_name;
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(empCid, matchedAcc.account_id, true);
          if (typeof liveBal === 'number') {
            updates.zoho_balance = liveBal;
          }
        } catch {}
      }
    }

    const updated = await db.saveEmployee({
      ...existing,
      ...updates,
      id: req.params.id
    });

    const { password: _pw, ...safe } = updated;
    res.json({ success: true, employee: safe });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE / Deactivate employee
router.delete('/:id', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const existing = await db.getEmployeeById(req.params.id);
    if (!existing || (!req.user?.is_super_admin && existing.company_id !== cid)) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }
    if (existing.is_super_admin) {
      return res.status(400).json({ success: false, error: 'Cannot delete the Super Administrator account.' });
    }

    if (req.query.hardDelete === 'true') {
      await db.deleteEmployee(req.params.id);
      return res.json({ success: true, message: 'Employee permanently deleted' });
    }

    await db.saveEmployee({ ...existing, is_active: false });
    res.json({ success: true, message: 'Employee deactivated successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Top-up
router.post('/:id/topup', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const { amount, notes, payment_mode = 'Bank Transfer' } = req.body;
    const emp = await db.getEmployeeById(req.params.id);
    if (!emp || (!req.user?.is_super_admin && emp.company_id !== cid)) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const topupAmt = parseFloat(amount);
    if (isNaN(topupAmt) || topupAmt <= 0) {
      return res.status(400).json({ success: false, error: 'Valid top-up amount is required' });
    }

    const nextZohoBal = Number((parseFloat(emp.zoho_balance ?? emp.current_balance ?? 0) + topupAmt).toFixed(3));
    await db.updateEmployeeZohoBalance(emp.id, nextZohoBal);

    await db.addSyncLog('topup', 'success', {
      employee_id: emp.id,
      amount: topupAmt,
      payment_mode,
      notes
    }, null, emp.company_id || cid);

    const refreshed = await db.getEmployeeById(emp.id);
    const { password: _pw, ...safe } = refreshed;
    res.json({ success: true, employee: safe, message: `Topped up ${topupAmt.toFixed(3)} successfully` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Create dedicated Zoho Books Petty Cash account for employee inside their company's Zoho Books
router.post('/:id/create-zoho-account', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const emp = await db.getEmployeeById(req.params.id);
    if (!emp || (!req.user?.is_super_admin && emp.company_id !== cid)) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const empCid = emp.company_id || cid;
    const zohoAcc = await zohoBooksService.createEmployeePettyCashAccount(empCid, emp);
    const updated = await db.saveEmployee({
      ...emp,
      petty_cash_account_id: zohoAcc.account_id,
      petty_cash_account_name: zohoAcc.account_name || `Petty Cash - ${emp.name}`
    });

    const { password: _pw, ...safe } = updated;
    res.json({ success: true, employee: safe, zoho_account: zohoAcc });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
