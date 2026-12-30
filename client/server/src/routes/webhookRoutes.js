const express = require('express');
const router = express.Router();
const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');

async function handleZohoWebhook(req, res) {
  try {
    const payload = req.body || {};
    const eventType = (req.headers['x-zoho-event'] || payload.event_type || payload.event || 'zoho_event').toLowerCase();

    // Determine target company from URL param `:companyId` or matching Zoho `organization_id`
    let cid = req.params.companyId || null;
    if (!cid && (payload.organization_id || req.headers['x-zoho-organization-id'])) {
      const orgId = String(payload.organization_id || req.headers['x-zoho-organization-id']);
      const allCompanies = await db.getCompanies(true);
      const matched = (allCompanies || []).find(c => String(c.zoho_organization_id || '') === orgId);
      if (matched) cid = matched.id;
    }
    if (!cid) cid = DEFAULT_COMPANY_ID;

    console.log(`📡 [Webhook:${cid}] Received Zoho Books webhook event: ${eventType}`);

    await db.addSyncLog('webhook_received', 'info', {
      company_id: cid,
      event_type: eventType,
      payload
    }, null, cid);

    const isDelete = eventType.includes('delete') ||
      payload.operation === 'delete' ||
      payload.action === 'delete';

    // Only handle deletion of an expense if it matches an existing synced zoho_journal_id in this company
    if (isDelete && (eventType.includes('expense') || payload.expense_id || payload.expense)) {
      const targetZohoId = payload.expense_id || payload.expense?.expense_id || payload.entity_id || payload.id;
      if (targetZohoId) {
        const existing = await db.getExpenseById(targetZohoId, cid);
        if (existing && existing.zoho_journal_id && String(existing.zoho_journal_id) === String(targetZohoId)) {
          console.log(`📡 [Webhook:${cid}] Synced expense ${existing.id} (Zoho ID: ${targetZohoId}) deleted in Zoho Books. Removing locally.`);
          await db.deleteExpense(existing.id);
        }
      }
    } else if (eventType.includes('project')) {
      zohoBooksService.syncProjects(cid).catch(err => console.error(`Webhook project sync error (${cid}):`, err.message));
    } else if (eventType.includes('chartofaccounts') || eventType.includes('account')) {
      zohoBooksService.syncChartOfAccounts(cid).catch(err => console.error(`Webhook COA sync error (${cid}):`, err.message));
    }

    res.json({ success: true, company_id: cid, message: 'Webhook received and processed' });
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
}

// POST /api/webhooks/zoho/:companyId (recommended per-company webhook URL)
router.post('/zoho/:companyId', handleZohoWebhook);

// POST /api/webhooks/zoho (backward-compatible, matches by organization_id or defaults to Bright Flowers)
router.post('/zoho', handleZohoWebhook);

module.exports = router;
