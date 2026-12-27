const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');

// GET all employees (with live Zoho balance + pending local draft deduction)
router.get('/', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';

    if (req.user && req.user.role === 'employee') {
      const emp = await db.getEmployeeById(req.user.id);
      if (emp && emp.petty_cash_account_id) {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(emp.petty_cash_account_id, forceRefresh);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeZohoBalance(emp.id, liveBal);
          }
        } catch {}
      }
      const updated = await db.getEmployeeById(req.user.id);
      const { password, ...safe } = updated || req.user;
      return res.json({ success: true, employees: [safe] });
    }

    const rawEmployees = await db.getRawEmployees();

    // Refresh live Zoho closing balances in parallel (cached 2 min unless ?refresh=true)
    const syncTasks = rawEmployees
      .filter(emp => emp.petty_cash_account_id)
      .map(async emp => {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(emp.petty_cash_account_id, forceRefresh);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeZohoBalance(emp.id, liveBal);
          }
        } catch {}
      });

    if (syncTasks.length > 0) {
      await Promise.allSettled(syncTasks);
    }

    const enrichedEmployees = await db.getEmployees();
    const safeEmployees = enrichedEmployees.map(e => {
      const { password, ...safe } = e;
      return safe;
    });
    res.json({ success: true, employees: safeEmployees });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET single employee by ID
router.get('/:id', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee' && req.user.id !== req.params.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only view your own details.' });
    }
    const employee = await db.getEmployeeById(req.params.id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }
    if (employee.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(employee.petty_cash_account_id, req.query.refresh === 'true');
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

// POST create employee (Admin only)
router.post('/', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }

    const {
      name,
      email,
      employee_code,
      password,
      role = 'employee',
      initial_float = 1000,
      department = 'General',
      default_project_id = null,
      petty_cash_account_id = null
    } = req.body;

    if (!name || !email || !employee_code) {
      return res.status(400).json({ success: false, error: 'Name, email, and employee code are required' });
    }

    const newEmp = {
      id: 'emp-' + uuidv4().substring(0, 8),
      name,
      email,
      employee_code,
      password: password || (role === 'admin' ? 'admin123' : 'emp123'),
      role,
      initial_float: parseFloat(initial_float) || 0,
      zoho_balance: parseFloat(initial_float) || 0,
      current_balance: parseFloat(initial_float) || 0,
      department,
      default_project_id,
      default_project_name: null,
      petty_cash_account_id,
      petty_cash_account_name: null,
      is_active: true
    };

    if (default_project_id) {
      const allProjects = await db.getZohoProjects();
      const matched = allProjects.find(p => p.project_id === default_project_id);
      newEmp.default_project_name = matched ? matched.project_name : null;
    }

    if (petty_cash_account_id) {
      const targetAccId = String(petty_cash_account_id);
      const allAccounts = await db.getZohoAccounts();
      let matchedAcc = allAccounts.find(a => String(a.account_id) === targetAccId);
      if (!matchedAcc) {
        try {
          const liveAccRes = await zohoBooksService.makeApiRequest(`/chartofaccounts/${targetAccId}`, 'GET');
          if (liveAccRes && liveAccRes.chart_of_account) {
            const acc = liveAccRes.chart_of_account;
            matchedAcc = {
              account_id: String(acc.account_id),
              account_name: acc.account_name,
              account_code: acc.account_code || '',
              account_type: acc.account_type,
              current_balance: parseFloat(acc.closing_balance || 0)
            };
            await db.setZohoAccounts([...allAccounts, matchedAcc]);
          }
        } catch (err) {
          console.warn('Direct Zoho account fetch notice:', err.message);
        }
      }

      if (!matchedAcc) {
        return res.status(400).json({ success: false, error: 'The selected Zoho Books petty cash account could not be found.' });
      }

      newEmp.petty_cash_account_id = matchedAcc.account_id;
      newEmp.petty_cash_account_name = matchedAcc.account_name;
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(matchedAcc.account_id, true);
        const bal = typeof liveBal === 'number' ? liveBal : (matchedAcc.current_balance || 0);
        newEmp.initial_float = bal;
        newEmp.zoho_balance = bal;
        newEmp.current_balance = bal;
      } catch {
        newEmp.zoho_balance = matchedAcc.current_balance || 0;
        newEmp.current_balance = newEmp.zoho_balance;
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
    if (req.user && req.user.role === 'employee' && req.user.id !== req.params.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only update your own details.' });
    }
    const existing = await db.getEmployeeById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const updates = { ...req.body };

    if (updates.default_project_id !== undefined) {
      if (updates.default_project_id) {
        const allProjects = await db.getZohoProjects();
        const matched = allProjects.find(p => p.project_id === updates.default_project_id);
        updates.default_project_name = matched ? matched.project_name : null;
      } else {
        updates.default_project_name = null;
      }
    }

    if (updates.petty_cash_account_id) {
      const targetAccId = String(updates.petty_cash_account_id);
      const allAccounts = await db.getZohoAccounts();
      let matchedAcc = allAccounts.find(a => String(a.account_id) === targetAccId);
      if (!matchedAcc) {
        try {
          const liveAccRes = await zohoBooksService.makeApiRequest(`/chartofaccounts/${targetAccId}`, 'GET');
          if (liveAccRes && liveAccRes.chart_of_account) {
            const acc = liveAccRes.chart_of_account;
            matchedAcc = {
              account_id: String(acc.account_id),
              account_name: acc.account_name,
              account_code: acc.account_code || '',
              account_type: acc.account_type,
              current_balance: parseFloat(acc.closing_balance || 0)
            };
            await db.setZohoAccounts([...allAccounts, matchedAcc]);
          }
        } catch (err) {
          console.warn('Direct Zoho account fetch in PUT notice:', err.message);
        }
      }

      if (matchedAcc) {
        updates.petty_cash_account_name = matchedAcc.account_name;
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(matchedAcc.account_id, true);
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

// DELETE / Deactivate employee (Admin only)
router.delete('/:id', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const { hardDelete } = req.query;
    if (hardDelete === 'true') {
      await db.deleteEmployee(req.params.id);
      return res.json({ success: true, message: 'Employee permanently deleted' });
    }

    const existing = await db.getEmployeeById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    await db.saveEmployee({ ...existing, is_active: false });
    res.json({ success: true, message: 'Employee deactivated successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Replenish / Top-up employee petty cash float
router.post('/:id/topup', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const { amount, notes, payment_mode = 'Bank Transfer' } = req.body;
    const emp = await db.getEmployeeById(req.params.id);
    if (!emp) {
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
    });

    const refreshed = await db.getEmployeeById(emp.id);
    const { password: _pw, ...safe } = refreshed;
    res.json({ success: true, employee: safe, message: `Topped up OMR ${topupAmt.toFixed(3)} successfully` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Create dedicated Zoho Books Petty Cash account for employee
router.post('/:id/create-zoho-account', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Access denied: Admin permissions required.' });
    }
    const emp = await db.getEmployeeById(req.params.id);
    if (!emp) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const zohoAcc = await zohoBooksService.createEmployeePettyCashAccount(emp);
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
