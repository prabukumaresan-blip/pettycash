const express = require('express');
const router = express.Router();
const { db } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');
const syncService = require('../services/syncService');

// GET Zoho connection status, token health & sync mode telemetry
router.get('/status', async (req, res) => {
  try {
    const [config, accounts, projects, contacts, allExpenses] = await Promise.all([
      db.getZohoConfig(),
      db.getZohoAccounts(),
      db.getZohoProjects(),
      db.getZohoContacts(),
      db.getExpenses({})
    ]);

    const isTokenExpired = config.token_expires_at
      ? new Date(config.token_expires_at).getTime() < Date.now()
      : true;

    const unsyncedDraftsCount = allExpenses.filter(e => !e.is_exported && !e.zoho_journal_id).length;
    const failedSyncCount = allExpenses.filter(e => e.sync_status === 'failed').length;
    const exportedSyncedCount = allExpenses.filter(e => e.is_exported && e.sync_status === 'synced').length;

    res.json({
      success: true,
      sync_policy: {
        mode: 'export_gated',
        description: 'Expenses stay local as drafts until exported. Zoho Books is written to strictly at export time.'
      },
      config: {
        client_id: config.client_id ? '••••••••' + config.client_id.slice(-6) : '',
        raw_client_id: config.client_id || '',
        redirect_uri: (config.redirect_uri && !config.redirect_uri.includes('localhost:5000'))
          ? config.redirect_uri
          : ((req.headers['x-forwarded-host'] || req.headers.host)
              ? `${req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')}://${req.headers['x-forwarded-host'] || req.headers.host}/api/zoho/callback`
              : 'https://pettycash-pearl.vercel.app/api/zoho/callback'),
        organization_id: config.organization_id || '',
        organization_name: config.organization_name || 'Bright Flowers Trading LLC',
        dc_region: config.dc_region || 'com',
        is_connected: Boolean(config.is_connected && config.refresh_token && !config.refresh_token.includes('demo_')),
        has_refresh_token: Boolean(config.refresh_token && !config.refresh_token.includes('demo_')),
        mock_mode: Boolean(config.mock_mode),
        token_expires_at: config.token_expires_at,
        is_token_expired: isTokenExpired,
        last_sync_at: config.last_sync_at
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

// GET OAuth 2.0 Authorization URL
router.get('/auth-url', async (req, res) => {
  try {
    const url = await zohoBooksService.getAuthorizationUrl(req);
    res.json({ success: true, url });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET OAuth 2.0 Callback handler
router.get('/callback', async (req, res) => {
  const { code, error } = req.query;

  const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const detectedOrigin = host ? `${protocol}://${host}` : 'https://pettycash-pearl.vercel.app';
  const frontendUrl = process.env.FRONTEND_URL || detectedOrigin;

  if (error) {
    return res.redirect(`${frontendUrl}/?zoho_error=${encodeURIComponent(error)}`);
  }

  if (!code) {
    return res.status(400).send('Authorization code missing');
  }

  try {
    await zohoBooksService.handleOAuthCallback(code, req);
    // Sync read-only reference data (Chart of Accounts, Projects, Balances) — NEVER pushes local drafts!
    await syncService.syncReferenceData();
    res.redirect(`${frontendUrl}/?zoho_connected=true`);
  } catch (err) {
    res.redirect(`${frontendUrl}/?zoho_error=${encodeURIComponent(err.message)}`);
  }
});

// POST Update Zoho Books Settings (Admin only)
router.post('/settings', async (req, res) => {
  try {
    if (req.user && req.user.role === 'employee') {
      return res.status(403).json({ success: false, error: 'Admin permissions required to modify Zoho settings.' });
    }
    const {
      client_id,
      client_secret,
      redirect_uri,
      organization_id,
      organization_name,
      dc_region,
      mock_mode
    } = req.body;

    const updates = {};
    if (client_id !== undefined) updates.client_id = client_id;
    if (client_secret !== undefined && client_secret !== '••••••••') updates.client_secret = client_secret;
    if (redirect_uri !== undefined) updates.redirect_uri = redirect_uri;
    if (organization_id !== undefined) updates.organization_id = organization_id;
    if (organization_name !== undefined) updates.organization_name = organization_name;
    if (dc_region !== undefined) updates.dc_region = dc_region;
    if (mock_mode !== undefined) updates.mock_mode = Boolean(mock_mode);

    const saved = await db.updateZohoConfig(updates);
    res.json({ success: true, message: 'Zoho configuration updated', config: saved });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Trigger manual REFERENCE DATA sync (Chart of Accounts, Projects, Contacts, Live Zoho Balances)
// Strictly NEVER pushes unexported expenses or deletes local drafts!
router.post('/sync', async (req, res) => {
  try {
    const result = await syncService.syncReferenceData();
    res.json({
      success: true,
      result,
      message: 'Refreshed Zoho Books Accounts, Projects, and live balances (local drafts untouched).'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Admin-only explicit reconciliation of already-exported expenses against Zoho Books
router.post('/reconcile', async (req, res) => {
  try {
    if (req.user && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Administrator permissions required.' });
    }
    const result = await zohoBooksService.reconcileExportedExpenses();
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Chart of Accounts
router.get('/chart-of-accounts', async (req, res) => {
  try {
    let accounts = await db.getZohoAccounts();
    const shouldRefresh = req.query.refresh === 'true' || !accounts || accounts.length === 0;
    if (shouldRefresh) {
      try {
        accounts = await zohoBooksService.syncChartOfAccounts();
      } catch (syncErr) {
        console.warn('Real-time chart of accounts sync notice:', syncErr.message);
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
      accounts,
      expense_accounts: expenseAccounts,
      cash_accounts: cashAccounts
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Projects
router.get('/projects', async (req, res) => {
  try {
    let projects = await db.getZohoProjects();
    const shouldRefresh = req.query.refresh === 'true' || !projects || projects.length === 0;
    if (shouldRefresh) {
      try {
        projects = await zohoBooksService.syncProjects();
      } catch (syncErr) {
        console.warn('Real-time projects sync notice:', syncErr.message);
      }
    }
    res.json({ success: true, projects: projects || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Synced Contacts
router.get('/contacts', async (req, res) => {
  try {
    const contacts = await db.getZohoContacts();
    res.json({ success: true, contacts });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET Sync Logs
router.get('/sync-logs', async (req, res) => {
  try {
    const logs = await db.getSyncLogs();
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
