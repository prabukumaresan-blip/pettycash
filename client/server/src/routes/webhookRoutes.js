const express = require('express');
const router = express.Router();
const { db } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');

// POST Webhook from Zoho Books
// Strictly respects Export-Gated Sync: NEVER pushes local drafts or pulls arbitrary Zoho expenses!
router.post('/zoho', async (req, res) => {
  try {
    const payload = req.body || {};
    const eventType = (req.headers['x-zoho-event'] || payload.event_type || payload.event || 'zoho_event').toLowerCase();

    console.log(`📡 [Webhook] Received Zoho Books webhook event: ${eventType}`);

    await db.addSyncLog('webhook_received', 'info', {
      event_type: eventType,
      payload
    });

    const isDelete = eventType.includes('delete') ||
      payload.operation === 'delete' ||
      payload.action === 'delete';

    // Only handle deletion of an expense if it matches an existing synced zoho_journal_id
    if (isDelete && (eventType.includes('expense') || payload.expense_id || payload.expense)) {
      const targetZohoId = payload.expense_id || payload.expense?.expense_id || payload.entity_id || payload.id;
      if (targetZohoId) {
        const existing = await db.getExpenseById(targetZohoId);
        if (existing && existing.zoho_journal_id && String(existing.zoho_journal_id) === String(targetZohoId)) {
          console.log(`📡 [Webhook] Synced expense ${existing.id} (Zoho ID: ${targetZohoId}) deleted in Zoho Books. Removing locally.`);
          await db.deleteExpense(existing.id);
        }
      }
    } else if (eventType.includes('project')) {
      zohoBooksService.syncProjects().catch(err => console.error('Webhook project sync error:', err.message));
    } else if (eventType.includes('chartofaccounts') || eventType.includes('account')) {
      zohoBooksService.syncChartOfAccounts().catch(err => console.error('Webhook COA sync error:', err.message));
    }

    res.json({ success: true, message: 'Webhook received and processed' });
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
