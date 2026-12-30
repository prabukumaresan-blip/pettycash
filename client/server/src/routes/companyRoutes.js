const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { db, supabase, isLiveSupabase, DEFAULT_COMPANY_ID } = require('../config/supabase');
const { requireAuth, requireSuperAdmin } = require('../middleware/authMiddleware');

const UPLOAD_DIR = process.env.VERCEL === '1'
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, '../../uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch {}
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB logo limit
});

function sanitizeCompany(comp) {
  if (!comp) return null;
  const {
    zoho_client_secret,
    zoho_access_token,
    zoho_refresh_token,
    ...safe
  } = comp;
  return {
    ...safe,
    zoho_has_secret: Boolean(zoho_client_secret),
    zoho_has_refresh_token: Boolean(zoho_refresh_token && !String(zoho_refresh_token).includes('demo_')),
    zoho_is_connected: Boolean(comp.zoho_is_connected && zoho_refresh_token && !String(zoho_refresh_token).includes('demo_'))
  };
}

// GET /api/companies — Super Admin sees all companies; regular users see only their single assigned company
router.get('/', requireAuth, async (req, res) => {
  try {
    const includeInactive = req.query.include_inactive === 'true' && req.user.is_super_admin;
    let companies = req.user.is_super_admin
      ? await db.getCompanies(includeInactive)
      : [await db.getCompanyById(req.user.company_id || DEFAULT_COMPANY_ID)].filter(Boolean);

    // Enrich with staff & expense counts for dashboard overview
    const [allEmployees, allExpenses] = await Promise.all([
      db.getRawEmployees(req.user.is_super_admin ? null : req.companyId),
      db.getExpenses(req.user.is_super_admin ? {} : { company_id: req.companyId })
    ]);

    const enriched = companies.map(comp => {
      const compEmps = allEmployees.filter(e => (e.company_id || DEFAULT_COMPANY_ID) === comp.id);
      const compExps = allExpenses.filter(e => (e.company_id || DEFAULT_COMPANY_ID) === comp.id);
      const unexportedCount = compExps.filter(e => !e.is_exported).length;
      const exportedCount = compExps.filter(e => Boolean(e.is_exported)).length;
      const unexportedTotal = compExps
        .filter(e => !e.is_exported)
        .reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

      return {
        ...sanitizeCompany(comp),
        stats: {
          staff_count: compEmps.filter(e => e.is_active !== false).length,
          unexported_count: unexportedCount,
          exported_count: exportedCount,
          unexported_total: Number(unexportedTotal.toFixed(comp.currency_decimals ?? 3))
        }
      };
    });

    res.json({ success: true, companies: enriched });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/companies/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    if (!req.user.is_super_admin && req.user.company_id !== req.params.id) {
      return res.status(403).json({ success: false, error: 'Access denied to this company.' });
    }
    const comp = await db.getCompanyById(req.params.id);
    if (!comp) return res.status(404).json({ success: false, error: 'Company not found' });
    res.json({ success: true, company: sanitizeCompany(comp) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/companies — Create a new company (Super Admin only)
router.post('/', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const {
      name,
      code,
      logo_url = '',
      currency_code = 'OMR',
      currency_decimals = 3,
      zoho_dc_region = 'com',
      zoho_organization_id = '',
      zoho_client_id = '',
      zoho_client_secret = '',
      zoho_redirect_uri = '',
      zoho_mock_mode = false
    } = req.body;

    if (!name || !name.trim() || !code || !code.trim()) {
      return res.status(400).json({ success: false, error: 'Company name and short code are required.' });
    }

    const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const existingAll = await db.getCompanies(true);
    if (existingAll.some(c => (c.code || '').toUpperCase() === cleanCode)) {
      return res.status(400).json({ success: false, error: `Company code "${cleanCode}" is already in use.` });
    }

    const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const defaultRedirect = host ? `${protocol}://${host}/api/zoho/callback` : 'https://pettycash-pearl.vercel.app/api/zoho/callback';

    const newCompany = {
      id: 'comp-' + uuidv4().substring(0, 8),
      name: name.trim(),
      code: cleanCode,
      logo_url: logo_url ? String(logo_url).trim() : '',
      currency_code: String(currency_code || 'OMR').toUpperCase().slice(0, 5),
      currency_decimals: Number.isInteger(Number(currency_decimals)) ? Number(currency_decimals) : 3,
      zoho_client_id: zoho_client_id || '',
      zoho_client_secret: zoho_client_secret || '',
      zoho_redirect_uri: zoho_redirect_uri || defaultRedirect,
      zoho_access_token: '',
      zoho_refresh_token: '',
      zoho_token_expires_at: null,
      zoho_organization_id: zoho_organization_id || '',
      zoho_organization_name: name.trim(),
      zoho_dc_region: zoho_dc_region || 'com',
      zoho_default_expense_account_id: '',
      zoho_default_expense_account_name: 'Other Expenses',
      zoho_is_connected: false,
      zoho_mock_mode: Boolean(zoho_mock_mode),
      zoho_last_sync_at: null,
      is_active: true
    };

    const saved = await db.saveCompany(newCompany);
    res.status(201).json({
      success: true,
      company: sanitizeCompany(saved),
      message: `Company "${saved.name}" created. Connect its Zoho Books account in Zoho Gateway.`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/companies/:id — Update company branding, currency, or status (Super Admin only)
router.put('/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    const existing = await db.getCompanyById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: 'Company not found' });

    const updates = { ...existing };
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body.code !== undefined) updates.code = String(req.body.code).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (req.body.logo_url !== undefined) updates.logo_url = String(req.body.logo_url).trim();
    if (req.body.currency_code !== undefined) updates.currency_code = String(req.body.currency_code).toUpperCase().slice(0, 5);
    if (req.body.currency_decimals !== undefined) updates.currency_decimals = Number(req.body.currency_decimals);
    if (req.body.is_active !== undefined) updates.is_active = Boolean(req.body.is_active);
    if (req.body.zoho_dc_region !== undefined) updates.zoho_dc_region = req.body.zoho_dc_region;
    if (req.body.zoho_organization_id !== undefined) updates.zoho_organization_id = req.body.zoho_organization_id;
    if (req.body.zoho_mock_mode !== undefined) updates.zoho_mock_mode = Boolean(req.body.zoho_mock_mode);

    const saved = await db.saveCompany(updates);
    res.json({ success: true, company: sanitizeCompany(saved), message: `Company "${saved.name}" updated.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/companies/:id/upload-logo — Upload a logo image for this company (Super Admin only)
router.post('/:id/upload-logo', requireAuth, requireSuperAdmin, upload.single('logo'), async (req, res) => {
  try {
    const existing = await db.getCompanyById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: 'Company not found' });
    if (!req.file) return res.status(400).json({ success: false, error: 'No logo image uploaded' });

    const ext = path.extname(req.file.originalname) || '.png';
    const fileName = `company_logo_${existing.id}_${Date.now()}${ext}`;
    let logoUrl = `/uploads/${fileName}`;

    if (isLiveSupabase && supabase) {
      try {
        const { data, error } = await supabase.storage
          .from('receipts')
          .upload(fileName, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
        if (!error && data) {
          const { data: pub } = supabase.storage.from('receipts').getPublicUrl(fileName);
          logoUrl = pub.publicUrl;
        } else {
          fs.writeFileSync(path.join(UPLOAD_DIR, fileName), req.file.buffer);
        }
      } catch {
        fs.writeFileSync(path.join(UPLOAD_DIR, fileName), req.file.buffer);
      }
    } else {
      fs.writeFileSync(path.join(UPLOAD_DIR, fileName), req.file.buffer);
    }

    const saved = await db.saveCompany({ ...existing, logo_url: logoUrl });
    res.json({ success: true, logo_url: logoUrl, company: sanitizeCompany(saved) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/companies/:id — Deactivate or delete company (Super Admin only)
router.delete('/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  try {
    if (req.params.id === DEFAULT_COMPANY_ID) {
      return res.status(400).json({ success: false, error: 'Cannot delete the primary default company.' });
    }
    const existing = await db.getCompanyById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: 'Company not found' });

    if (req.query.hardDelete === 'true') {
      await db.deleteCompany(req.params.id);
      return res.json({ success: true, message: 'Company permanently deleted.' });
    }

    await db.saveCompany({ ...existing, is_active: false });
    res.json({ success: true, message: `Company "${existing.name}" deactivated.` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
