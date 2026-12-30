const express = require('express');
const router = express.Router();
const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');
const syncService = require('../services/syncService');

function detectOrigin(req) {
  const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return host ? `${protocol}://${host}` : 'https://pettycash-pearl.vercel.app';
}

// GET Zoho connection status, token health & sync mode telemetry for the active company
router.get('/status', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const [company, config, accounts, projects, contacts, allExpenses] = await Promise.all([
      db.getCompanyById(cid),
      db.getZohoConfig(cid),
      db.getZohoAccounts(cid),
      db.getZohoProjects(cid),
      db.getZohoContacts(cid),
      db.getExpenses({ company_id: cid })
    ]);

    const cfg = config || {};
    const isTokenExpired = cfg.token_expires_at
      ? new Date(cfg.token_expires_at).getTime() < Date.now()
      : true;

    const unsyncedDraftsCount = allExpenses.filter(e => !e.is_exported && !e.zoho_journal_id).length;
    const failedSyncCount = allExpenses.filter(e => e.sync_status === 'failed').length;
    const exportedSyncedCount = allExpenses.filter(e => e.is_exported && e.sync_status === 'synced').length;
    const origin = detectOrigin(req);

    res.json({
      success: true,
      company_id: cid,
      company: company ? {
        id: company.id,
        name: company.name,
        code: company.code,
        currency_code: company.currency_code || 'OMR',
        currency_decimals: Number.isInteger(company.currency_decimals) ? company.currency_decimals : 3
      } : null,
      sync_policy: {
        mode: 'export_gated',
        description: 'Expenses stay local as drafts until exported. Zoho Books is written to strictly at export time.'
      },
      webhook_url: `${origin}/api/webhooks/zoho/${cid}`,
      config: {
        client_id: cfg.client_id ? '••••••••' + cfg.client_id.slice(-6) : '',
        raw_client_id: cfg.client_id || '',
        has_client_secret: Boolean(cfg.client_secret),
        redirect_uri: (cfg.redirect_uri && !cfg.redirect_uri.includes('localhost:5000'))
          ? cfg.redirect_uri
          : `${origin}/api/zoho/callback`,
        organization_id: cfg.organization_id || '',
        organization_name: cfg.organization_name || company?.name || '',
        dc_region: cfg.dc_region || 'com',
        default_expense_account_id: cfg.default_expense_account_id || '',
        default_expense_account_name: cfg.default_expense_account_name || 'Other Expenses',
        is_connected: Boolean(cfg.is_connected && cfg.refresh_token && !cfg.refresh_token.includes('demo_')),
        has_refresh_token: Boolean(cfg.refresh_token && !cfg.refresh_token.includes('demo_')),
        mock_mode: Boolean(cfg.mock_mode),
        token_expires_at: cfg.token_expires_at || null,
        is_token_expired: isTokenExpired,
        last_sync_at: cfg.last_sync_at || null
      },
      counts: {
        accounts: accounts.length,
        projects: projects.length,
        contacts: contacts.length,
        unsynced_drafts: unsyncedDraftsCount,
        failed_sync: failedSyncCount,
        exported_synced: exportedSyncedCount
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET OAuth 2.0 Authorization URL scoped to active company via state
router.get('/auth-url', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const url = await zohoBooksService.getAuthorizationUrl(cid, req);
    res.json({ success: true, company_id: cid, url });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET OAuth 2.0 Callback handler (shared callback URL for ALL companies — decodes companyId from state!)
router.get('/callback', async (req, res) => {
  const { code, error, state } = req.query;
  const { companyId } = zohoBooksService.decodeOAuthState(state);
  const cid = companyId || DEFAULT_COMPANY_ID;

  const detectedOrigin = detectOrigin(req);
  const frontendUrl = process.env.FRONTEND_URL || detectedOrigin;

  if (error) {
    return res.redirect(`${frontendUrl}/?zoho_error=${encodeURIComponent(error)}&company_id=${encodeURIComponent(cid)}`);
  }

  if (!code) {
    return res.status(400).send('Authorization code missing');
  }

  try {
    await zohoBooksService.handleOAuthCallback(code, cid, req);
    // Sync read-only reference data for THIS company (Chart of Accounts, Projects, Balances) — NEVER pushes local drafts!
    await syncService.syncReferenceData(cid);
    res.redirect(`${frontendUrl}/?zoho_connected=true&company_id=${encodeURIComponent(cid)}`);
  } catch (err) {
    res.redirect(`${frontendUrl}/?zoho_error=${encodeURIComponent(err.message)}&company_id=${encodeURIComponent(cid)}`);
  }
});

// GET List Zoho Books Organizations accessible by this company's OAuth connection
router.get('/organizations', async (req, res) => {
  try {
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Admin permissions required.' });
    }
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const organizations = await zohoBooksService.listOrganizations(cid);
    res.json({ success: true, company_id: cid, organizations });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Update Zoho Books Settings for the active company (Admin / Super Admin only)
router.post('/settings', async (req, res) => {
  try {
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Admin permissions required to modify Zoho settings.' });
    }
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const {
      client_id,
      client_secret,
      redirect_uri,
      organization_id,
      organization_name,
      dc_region,
      default_expense_account_id,
      default_expense_account_name,
      mock_mode
    } = req.body;

    const updates = {};
    if (client_id !== undefined) updates.client_id = String(client_id).trim();
    if (client_secret !== undefined && client_secret !== '' && client_secret !== '••••••••') {
      updates.client_secret = String(client_secret).trim();
    }
    if (redirect_uri !== undefined) updates.redirect_uri = String(redirect_uri).trim();
    if (organization_id !== undefined) updates.organization_id = String(organization_id).trim();
    if (organization_name !== undefined) updates.organization_name = String(organization_name).trim();
    if (dc_region !== undefined) updates.dc_region = String(dc_region).trim();
    if (default_expense_account_id !== undefined) updates.default_expense_account_id = String(default_expense_account_id).trim();
    if (default_expense_account_name !== undefined) updates.default_expense_account_name = String(default_expense_account_name).trim();
    if (mock_mode !== undefined) updates.mock_mode = Boolean(mock_mode);

    const saved = await db.updateZohoConfig(updates, cid);
    res.json({ success: true, company_id: cid, message: 'Zoho configuration updated for company', config: saved });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Copy Zoho Books OAuth credentials from another connected company (Super Admin only)
// Useful when multiple LLCs / organizations live under the same Zoho Books account with different Organization IDs.
router.post('/copy-oauth', async (req, res) => {
  try {
    if (!req.user || !req.user.is_super_admin) {
      return res.status(403).json({ success: false, error: 'Super Admin permissions required.' });
    }
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const {
      source_company_id = DEFAULT_COMPANY_ID,
      organization_id,
      organization_name,
      sync_now = true
    } = req.body || {};

    const sourceCfg = await db.getZohoConfig(source_company_id);
    if (!sourceCfg || !sourceCfg.client_id || !sourceCfg.refresh_token) {
      return res.status(400).json({
        success: false,
        error: `Source company (${source_company_id}) does not have an active Zoho OAuth connection to copy.`
      });
    }

    const updates = {
      client_id: sourceCfg.client_id,
      client_secret: sourceCfg.client_secret,
      redirect_uri: sourceCfg.redirect_uri,
      access_token: sourceCfg.access_token,
      refresh_token: sourceCfg.refresh_token,
      token_expires_at: sourceCfg.token_expires_at,
      dc_region: sourceCfg.dc_region || 'com',
      is_connected: true,
      mock_mode: false
    };
    if (organization_id !== undefined && String(organization_id).trim()) {
      updates.organization_id = String(organization_id).trim();
    }
    if (organization_name !== undefined && String(organization_name).trim()) {
      updates.organization_name = String(organization_name).trim();
    }

    const saved = await db.updateZohoConfig(updates, cid);
    let syncResult = null;
    if (sync_now && saved?.organization_id) {
      syncResult = await syncService.syncReferenceData(cid);
    }

    res.json({
      success: true,
      company_id: cid,
      message: `Connected Zoho Books OAuth from ${source_company_id}${saved?.organization_id ? ` (Org #${saved.organization_id})` : ''}.`,
      config: {
        organization_id: saved?.organization_id || '',
        organization_name: saved?.organization_name || '',
        dc_region: saved?.dc_region || 'com',
        is_connected: Boolean(saved?.is_connected),
        default_expense_account_id: saved?.default_expense_account_id || '',
        default_expense_account_name: saved?.default_expense_account_name || 'Other Expenses'
      },
      sync_result: syncResult
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Trigger manual REFERENCE DATA sync for the active company
// Strictly NEVER pushes unexported expenses or deletes local drafts!
router.post('/sync', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const result = await syncService.syncReferenceData(cid);
    res.json({
      success: true,
      company_id: cid,
      result,
      message: 'Refreshed Zoho Books Accounts, Projects, and live balances (local drafts untouched).'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Admin-only explicit reconciliation of already-exported expenses against active company's Zoho Books
router.post('/reconcile', async (req, res) => {
  try {
    if (req.user && !req.user.is_super_admin && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Administrator permissions required.' });
    }
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const result = await zohoBooksService.reconcileExportedExpenses(cid);
    res.json({ success: true, company_id: cid, result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Chart of Accounts for active company
router.get('/chart-of-accounts', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    let accounts = await db.getZohoAccounts(cid);
    const shouldRefresh = req.query.refresh === 'true' || !accounts || accounts.length === 0;
    if (shouldRefresh) {
      try {
        accounts = await zohoBooksService.syncChartOfAccounts(cid);
      } catch (syncErr) {
        console.warn(`Real-time chart of accounts sync notice (${cid}):`, syncErr.message);
      }
    }
    accounts = accounts || [];
    accounts.sort((a, b) => (a.account_name || '').localeCompare(b.account_name || ''));
    const expenseAccounts = accounts.filter(a => (a.account_type || '').toLowerCase() === 'expense');
    const cashAccounts = accounts.filter(a => {
      const t = (a.account_type || '').toLowerCase();
      const n = (a.account_name || '').toLowerCase();
      return t === 'cash' || t === 'bank' || t === 'other_current_asset' || n.includes('petty') || n.includes('cash') || n.includes('shaibani');
    });
    res.json({
      success: true,
      company_id: cid,
      accounts,
      expense_accounts: expenseAccounts,
      cash_accounts: cashAccounts
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Active Projects for active company
router.get('/projects', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    let projects = await db.getZohoProjects(cid);
    const shouldRefresh = req.query.refresh === 'true' || !projects || projects.length === 0;
    if (shouldRefresh) {
      try {
        projects = await zohoBooksService.syncProjects(cid);
      } catch (syncErr) {
        console.warn(`Real-time projects sync notice (${cid}):`, syncErr.message);
      }
    }
    const activeOnly = (projects || []).filter(
      p => String(p.status || 'active').toLowerCase() === 'active'
    );
    res.json({ success: true, company_id: cid, projects: activeOnly });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Contacts for active company
router.get('/contacts', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const contacts = await db.getZohoContacts(cid);
    res.json({ success: true, company_id: cid, contacts });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Sync Logs for active company
router.get('/sync-logs', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const logs = await db.getSyncLogs(cid);
    res.json({ success: true, company_id: cid, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
