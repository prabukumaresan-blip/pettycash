const express = require('express');
const router = express.Router();
const { db, DEFAULT_COMPANY_ID, isSuperAdminUser } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');
const { requireAuth } = require('../middleware/authMiddleware');

function sanitizeEmployee(emp) {
  if (!emp) return null;
  const { password, ...safe } = emp;
  return {
    ...safe,
    company_id: safe.company_id || DEFAULT_COMPANY_ID,
    is_super_admin: isSuperAdminUser(safe)
  };
}

function sanitizeCompanyBrief(comp) {
  if (!comp) return null;
  const { zoho_client_secret, zoho_access_token, zoho_refresh_token, ...safe } = comp;
  return {
    ...safe,
    zoho_is_connected: Boolean(comp.zoho_is_connected && zoho_refresh_token && !String(zoho_refresh_token).includes('demo_'))
  };
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your Employee Code or Email, and Password.'
      });
    }

    const emp = await db.getEmployeeByLogin(identifier);

    if (!emp) {
      return res.status(401).json({
        success: false,
        error: 'No employee account found with that email or employee code.'
      });
    }

    if (emp.is_active === false) {
      return res.status(403).json({
        success: false,
        error: 'This employee account is deactivated. Please contact your administrator.'
      });
    }

    const expectedPassword = emp.password || (emp.role === 'admin' ? 'admin123' : 'emp123');

    if (password !== expectedPassword) {
      return res.status(401).json({
        success: false,
        error: 'Invalid password. Please check your credentials and try again.'
      });
    }

    const empCompanyId = emp.company_id || DEFAULT_COMPANY_ID;
    const superAdmin = isSuperAdminUser(emp);

    // Check that user's assigned company is active (Super Admin always allowed)
    const assignedCompany = await db.getCompanyById(empCompanyId);
    if (!superAdmin && assignedCompany && assignedCompany.is_active === false) {
      return res.status(403).json({
        success: false,
        error: 'Your company account is currently inactive. Please contact your administrator.'
      });
    }

    // Refresh official Zoho Books closing balance for user's company (read-only)
    if (emp.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(empCompanyId, emp.petty_cash_account_id);
        if (typeof liveBal === 'number') {
          await db.updateEmployeeZohoBalance(emp.id, liveBal);
        }
      } catch {}
    }

    const enrichedEmp = await db.getEmployeeById(emp.id);
    const accessibleCompanies = superAdmin
      ? await db.getCompanies(false)
      : [assignedCompany].filter(Boolean);

    const token = `pc-token-${emp.id}`;

    res.json({
      success: true,
      token,
      employee: sanitizeEmployee(enrichedEmp || emp),
      company: sanitizeCompanyBrief(assignedCompany || accessibleCompanies[0]),
      companies: accessibleCompanies.map(sanitizeCompanyBrief)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/auth/me — Validate session & return fresh profile + accessible companies
router.get('/me', requireAuth, async (req, res) => {
  try {
    const rawEmp = await db.getEmployeeById(req.user.id);
    if (!rawEmp) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }

    const empCompanyId = rawEmp.company_id || DEFAULT_COMPANY_ID;
    const superAdmin = isSuperAdminUser(rawEmp);

    if (rawEmp.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(empCompanyId, rawEmp.petty_cash_account_id);
        if (typeof liveBal === 'number') {
          await db.updateEmployeeZohoBalance(rawEmp.id, liveBal);
        }
      } catch {}
    }

    const refreshed = await db.getEmployeeById(rawEmp.id);
    const activeCompany = await db.getCompanyById(req.companyId || empCompanyId);
    const accessibleCompanies = superAdmin
      ? await db.getCompanies(false)
      : [await db.getCompanyById(empCompanyId)].filter(Boolean);

    res.json({
      success: true,
      employee: sanitizeEmployee(refreshed || rawEmp),
      company: sanitizeCompanyBrief(activeCompany || accessibleCompanies[0]),
      companies: accessibleCompanies.map(sanitizeCompanyBrief)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out successfully.' });
});

router.get('/demo-accounts', async (req, res) => {
  res.json({ success: true, accounts: [] });
});

module.exports = router;
