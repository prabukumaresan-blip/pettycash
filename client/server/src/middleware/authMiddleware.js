const { db, DEFAULT_COMPANY_ID, isSuperAdminUser } = require('../config/supabase');

// Loads authenticated employee into req.user AND resolves strict tenant context (req.companyId, req.company).
// Rule: Strictly 1 company per user, EXCEPT Super Admin (kumaresan@company.com) who can switch to any company.
async function authenticateUser(req, res, next) {
  try {
    let empId = req.headers['x-employee-id'];
    const authHeader = req.headers['authorization'];

    if (!empId && authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();
      if (token.startsWith('pc-token-')) {
        empId = token.replace('pc-token-', '');
      } else {
        empId = token;
      }
    }

    if (empId) {
      const emp = await db.getEmployeeById(empId);
      if (emp && emp.is_active !== false) {
        const superAdmin = isSuperAdminUser(emp);
        req.user = {
          ...emp,
          company_id: emp.company_id || DEFAULT_COMPANY_ID,
          is_super_admin: superAdmin
        };
        req.employee = req.user;

        // Super Admin can target any company via x-company-id header or query; regular users are locked to their single company
        const requestedCompanyId = req.headers['x-company-id'] || req.query?.company_id || null;
        if (superAdmin && requestedCompanyId) {
          req.companyId = String(requestedCompanyId);
        } else {
          req.companyId = req.user.company_id || DEFAULT_COMPANY_ID;
        }
      }
    }

    if (!req.companyId) {
      req.companyId = String(req.headers['x-company-id'] || req.query?.company_id || DEFAULT_COMPANY_ID);
    }

    req.company = await db.getCompanyById(req.companyId);
  } catch (err) {
    console.warn('Auth/tenant extraction error:', err.message);
    if (!req.companyId) req.companyId = DEFAULT_COMPANY_ID;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please log in.'
    });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'admin' && !req.user.is_super_admin)) {
    return res.status(403).json({
      success: false,
      error: 'Administrative permissions required for this action.'
    });
  }
  next();
}

function requireSuperAdmin(req, res, next) {
  if (!req.user || !req.user.is_super_admin) {
    return res.status(403).json({
      success: false,
      error: 'Super Administrator permissions required to manage companies.'
    });
  }
  next();
}

module.exports = {
  authenticateUser,
  requireAuth,
  requireAdmin,
  requireSuperAdmin
};
