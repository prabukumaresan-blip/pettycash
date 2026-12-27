const express = require('express');
const router = express.Router();
const { db } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');
const { requireAuth } = require('../middleware/authMiddleware');

function sanitizeEmployee(emp) {
  if (!emp) return null;
  const { password, ...safe } = emp;
  return safe;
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

    const employees = await db.getRawEmployees();
    const cleanId = identifier.trim().toLowerCase();

    const emp = employees.find(
      e =>
        (e.email && e.email.toLowerCase() === cleanId) ||
        (e.employee_code && e.employee_code.toLowerCase() === cleanId)
    );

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

    // Refresh official Zoho Books closing balance (read-only; NEVER pushes draft expenses!)
    if (emp.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(emp.petty_cash_account_id);
        if (typeof liveBal === 'number') {
          await db.updateEmployeeZohoBalance(emp.id, liveBal);
        }
      } catch (zErr) {
        console.warn('Could not refresh Zoho balance during login:', zErr.message);
      }
    }

    const enrichedEmp = await db.getEmployeeById(emp.id);
    const token = `pc-token-${emp.id}`;

    res.json({
      success: true,
      token,
      employee: sanitizeEmployee(enrichedEmp || emp)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/auth/me - Validate current session and return fresh balance summary
router.get('/me', requireAuth, async (req, res) => {
  try {
    const rawEmp = await db.getEmployeeById(req.user.id);
    if (!rawEmp) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }

    if (rawEmp.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(rawEmp.petty_cash_account_id);
        if (typeof liveBal === 'number') {
          await db.updateEmployeeZohoBalance(rawEmp.id, liveBal);
        }
      } catch {
        // Soft fail — use cached Zoho balance
      }
    }

    const refreshed = await db.getEmployeeById(rawEmp.id);
    res.json({
      success: true,
      employee: sanitizeEmployee(refreshed || rawEmp)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out successfully.' });
});

// GET /api/auth/demo-accounts
router.get('/demo-accounts', async (req, res) => {
  res.json({ success: true, accounts: [] });
});

module.exports = router;
