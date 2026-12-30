const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const { Parser } = require('json2csv');
const PDFDocument = require('pdfkit');
const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');
const syncService = require('../services/syncService');

const UPLOAD_DIR = process.env.VERCEL === '1'
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, '../../uploads');

// Resolve active company for report headers, currency, and tenant scoping
async function resolveReportCompany(req, payload = {}) {
  if (req.company) return req.company;
  const cid = req.companyId || payload.company_id || DEFAULT_COMPANY_ID;
  const comp = await db.getCompanyById(cid);
  return comp || {
    id: cid,
    name: 'Bright Flowers Trading LLC',
    code: 'BFT',
    currency_code: 'OMR',
    currency_decimals: 3,
    logo_url: '/logo-192.png'
  };
}

// Resolve a readable logo source (Buffer or local file path) for PDFKit
async function resolvePdfLogoSource(company) {
  const url = company?.logo_url || '';
  if (url.startsWith('data:image/')) {
    const match = url.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
    if (match && match[2]) {
      return Buffer.from(match[2], 'base64');
    }
  }
  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        return Buffer.from(arr);
      }
    } catch {}
  }
  if (url.startsWith('/uploads/')) {
    const fileName = path.basename(url);
    const uploadCandidate = path.join(UPLOAD_DIR, fileName);
    if (fs.existsSync(uploadCandidate)) return uploadCandidate;
  }
  if (!company?.id || company.id === DEFAULT_COMPANY_ID || url === '/logo-192.png') {
    const defaultLogo = path.join(__dirname, '../assets/logo.png');
    if (fs.existsSync(defaultLogo)) return defaultLogo;
  }
  return null;
}

// Helper to filter expenses strictly scoped to companyId
async function getFilteredExpenses(query, user, companyId) {
  const cid = companyId || DEFAULT_COMPANY_ID;
  let effectiveUser = user;
  if (!effectiveUser && query.auth_user_id) {
    effectiveUser = await db.getEmployeeById(query.auth_user_id);
  }

  let effectiveEmployeeId = query.employee_id;
  if (effectiveUser && !effectiveUser.is_super_admin && effectiveUser.role === 'employee') {
    effectiveEmployeeId = effectiveUser.id;
  }

  if (query.expense_ids) {
    const idList = Array.isArray(query.expense_ids)
      ? query.expense_ids.map(String)
      : String(query.expense_ids).split(',').map(s => s.trim()).filter(Boolean);
    const matched = await db.getExpensesByIds(idList, cid);
    if (effectiveUser && !effectiveUser.is_super_admin && effectiveUser.role === 'employee') {
      return matched.filter(e => e.employee_id === effectiveUser.id);
    }
    return matched;
  }

  const {
    project_id,
    customer_id,
    start_date,
    end_date,
    sync_status,
    search,
    added_to_report,
    is_exported
  } = query;

  let expenses = await db.getExpenses({
    company_id: cid,
    employee_id: effectiveEmployeeId,
    project_id,
    start_date,
    end_date,
    search,
    added_to_report,
    is_exported
  });

  if (customer_id) {
    expenses = expenses.filter(e => e.customer_id === customer_id);
  }
  if (sync_status) {
    expenses = expenses.filter(e => e.sync_status === sync_status);
  }

  return expenses;
}

// GET Report data & summaries (read-only, scoped to active company)
router.get('/', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (req.query.resync === 'true') {
      await syncService.syncReferenceData(cid);
    }

    const expenses = await getFilteredExpenses(req.query, req.user, cid);

    const totalAmount = expenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
    const syncedCount = expenses.filter(e => e.sync_status === 'synced').length;
    const pendingCount = expenses.filter(e => e.sync_status !== 'synced').length;

    const projectBreakdown = {};
    expenses.forEach(e => {
      const pName = e.project_name || 'General Operations';
      projectBreakdown[pName] = (projectBreakdown[pName] || 0) + parseFloat(e.amount || 0);
    });

    const categoryBreakdown = {};
    expenses.forEach(e => {
      const cName = e.category_name || 'Other Expenses';
      categoryBreakdown[cName] = (categoryBreakdown[cName] || 0) + parseFloat(e.amount || 0);
    });

    res.json({
      success: true,
      company_id: cid,
      meta: {
        total_records: expenses.length,
        total_amount: totalAmount,
        synced_count: syncedCount,
        pending_count: pendingCount,
        date_range: {
          start: req.query.start_date || null,
          end: req.query.end_date || null
        }
      },
      analytics: {
        project_breakdown: projectBreakdown,
        category_breakdown: categoryBreakdown
      },
      expenses
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/reports/export-and-sync
 * PRIMARY EXPORT GATEWAY (per company):
 * Syncs all selected unsynced/modified expenses to the active company's Zoho Books account
 * and locks them as exported.
 */
router.post('/export-and-sync', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const { expense_ids, report_id } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Please select at least one expense to export and sync to Zoho Books.'
      });
    }

    const result = await syncService.syncExpensesForExport(cid, expense_ids, {
      user: req.user,
      reportId: report_id || null
    });

    res.json(result);
  } catch (err) {
    console.error('POST /api/reports/export-and-sync error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Backward-compatible POST /api/reports/mark-exported — STRICTLY routes through company Zoho export sync!
router.post('/mark-exported', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const { expense_ids, report_id } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'expense_ids array is required' });
    }

    const result = await syncService.syncExpensesForExport(cid, expense_ids, {
      user: req.user,
      reportId: report_id || null
    });

    res.json({
      ...result,
      updated_count: result.exported_count,
      expenses: result.exported_expenses,
      message: result.failed_count === 0
        ? `Synced & exported ${result.exported_count} expense(s) to Zoho Books (${result.report_id})`
        : `Exported ${result.exported_count} expense(s); ${result.failed_count} failed to sync with Zoho Books.`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// CSV Export Handler (GET and POST)
const handleCsvExport = async (req, res) => {
  try {
    const payload = req.method === 'POST' ? { ...req.query, ...req.body } : req.query;
    const company = await resolveReportCompany(req, payload);
    const cid = company.id || DEFAULT_COMPANY_ID;
    const currencyCode = company.currency_code || 'OMR';
    const decimals = Number.isInteger(company.currency_decimals) ? company.currency_decimals : 3;

    let expenses = await getFilteredExpenses(payload, req.user, cid);
    if (expenses.length === 0 && Array.isArray(payload.expenses) && payload.expenses.length > 0) {
      const ids = payload.expenses.map(e => e.id).filter(Boolean);
      expenses = ids.length ? await db.getExpensesByIds(ids, cid) : payload.expenses;
    }

    if (expenses.length === 0) {
      return res.status(400).json({ success: false, error: 'No expenses found to export.' });
    }

    const isReprint = payload.is_reprint === 'true' || payload.is_reprint === true;
    const shouldSyncAndExport = !isReprint && payload.mark_exported !== 'false' && payload.mark_exported !== false;

    if (shouldSyncAndExport) {
      const needsExportIds = expenses
        .filter(e => !e.is_exported || e.sync_status !== 'synced')
        .map(e => e.id);

      if (needsExportIds.length > 0) {
        const syncResult = await syncService.syncExpensesForExport(cid, needsExportIds, {
          user: req.user,
          reportId: payload.report_id || null
        });
        if (syncResult.exported_count === 0 && syncResult.failed_count > 0) {
          return res.status(400).json({
            success: false,
            error: `Zoho Books sync failed for all expenses: ${syncResult.failed[0]?.error || 'Unknown error'}`,
            sync_result: syncResult
          });
        }
        const allIds = expenses.map(e => e.id);
        const refreshed = await db.getExpensesByIds(allIds, cid);
        expenses = refreshed.filter(e => e.is_exported && e.sync_status === 'synced');
      }
    }

    const fields = [
      { label: 'Company', value: () => company.name || 'Company' },
      { label: 'Report ID', value: row => row.report_id || '—' },
      { label: 'Date', value: 'expense_date' },
      { label: 'Employee', value: 'employee_name' },
      { label: 'Paid Through Account', value: row => row.paid_through_account_name || `Petty Cash - ${row.employee_name}` },
      { label: 'Expense Account', value: row => row.category_name || 'Other Expenses' },
      { label: 'Project', value: row => row.project_name || 'General Operations' },
      { label: 'Invoice Number', value: row => row.invoice_number || 'N/A' },
      { label: `Amount (${currencyCode})`, value: row => parseFloat(row.amount || 0).toFixed(decimals) },
      { label: 'Description', value: 'description' },
      { label: 'Zoho Books Expense ID', value: row => row.zoho_journal_id || 'Not Synced' },
      { label: 'Zoho Voucher No.', value: row => (row.zoho_journal_number && row.zoho_journal_number !== 'N/A') ? row.zoho_journal_number : '—' },
      { label: 'Sync Status', value: 'sync_status' },
      { label: 'Exported At', value: row => row.exported_at ? new Date(row.exported_at).toISOString().substring(0, 10) : '—' }
    ];

    const json2csvParser = new Parser({ fields });
    const csv = json2csvParser.parse(expenses);

    const reportTag = expenses[0]?.report_id || `petty_cash_report_${Date.now()}`;
    res.header('Content-Type', 'text/csv');
    res.attachment(`${reportTag}.csv`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

router.get('/export/csv', handleCsvExport);
router.post('/export/csv', handleCsvExport);

// PDF Export Handler (GET and POST)
// Syncs unsynced expenses to the active company's Zoho Books first if mark_exported !== 'false',
// then renders executive PDF statement branded dynamically for that company.
const handlePdfExport = async (req, res) => {
  try {
    const payload = req.method === 'POST' ? { ...req.query, ...req.body } : req.query;
    const company = await resolveReportCompany(req, payload);
    const cid = company.id || DEFAULT_COMPANY_ID;
    const companyName = company.name || 'Company';
    const currencyCode = company.currency_code || 'OMR';
    const decimals = Number.isInteger(company.currency_decimals) ? company.currency_decimals : 3;

    let expenses = await getFilteredExpenses(payload, req.user, cid);
    if (expenses.length === 0 && Array.isArray(payload.expenses) && payload.expenses.length > 0) {
      const ids = payload.expenses.map(e => e.id).filter(Boolean);
      expenses = ids.length ? await db.getExpensesByIds(ids, cid) : payload.expenses;
    }

    if (expenses.length === 0) {
      return res.status(400).json({ success: false, error: 'No expenses found to generate PDF.' });
    }

    const isReprint = payload.is_reprint === 'true' || payload.is_reprint === true;
    const shouldSyncAndExport = !isReprint && payload.mark_exported !== 'false' && payload.mark_exported !== false;

    if (shouldSyncAndExport) {
      const needsExportIds = expenses
        .filter(e => !e.is_exported || e.sync_status !== 'synced')
        .map(e => e.id);

      if (needsExportIds.length > 0) {
        const syncResult = await syncService.syncExpensesForExport(cid, needsExportIds, {
          user: req.user,
          reportId: payload.report_id || null
        });
        if (syncResult.exported_count === 0 && syncResult.failed_count > 0) {
          return res.status(400).json({
            success: false,
            error: `Zoho Books sync failed for all expenses: ${syncResult.failed[0]?.error || 'Unknown error'}`,
            sync_result: syncResult
          });
        }
        const allIds = expenses.map(e => e.id);
        const refreshed = await db.getExpensesByIds(allIds, cid);
        expenses = refreshed.filter(e => e.is_exported && e.sync_status === 'synced');
      }
    }

    const totalAmount = expenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
    const syncedCount = expenses.filter(e => e.sync_status === 'synced' && e.zoho_journal_id).length;
    const reportNumber = payload.report_id || expenses[0]?.report_id || `REP-${Date.now()}`;

    const isInline = payload.inline === 'true' || payload.inline === true;
    const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => {
      const pdfBuffer = Buffer.concat(chunks);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', pdfBuffer.length);
      res.setHeader('Content-Disposition', `${isInline ? 'inline' : 'attachment'}; filename=${reportNumber}.pdf`);
      res.send(pdfBuffer);
    });
    doc.on('error', (err) => {
      console.error('PDF generation error:', err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err.message });
      }
    });

    // Dynamic Company Header Branding with Logo
    const logoSource = await resolvePdfLogoSource(company);
    let logoRendered = false;
    if (logoSource) {
      try {
        doc.image(logoSource, 40, 24, { fit: [52, 52] });
        logoRendered = true;
      } catch (err) {
        console.warn('Could not render company logo in PDF:', err.message);
      }
    }

    const textX = logoRendered ? 102 : 40;
    doc.fillColor('#0f172a').fontSize(15).font('Helvetica-Bold').text(companyName.toUpperCase(), textX, 26, { width: 270 });

    const uniqueEmployees = [...new Set(expenses.map(e => e.employee_name).filter(Boolean))];
    const claimName = uniqueEmployees.length === 1 ? uniqueEmployees[0] : (uniqueEmployees.length > 1 ? 'Multiple Staff Accounts' : (req.user?.name || 'Employee'));
    const subtitle = isReprint
      ? `Petty Cash Claim Statement — ${claimName} (Official Archive Copy)`
      : `Petty Cash Claim Statement — ${claimName}`;
    doc.fillColor('#475569').fontSize(9.5).font('Helvetica').text(subtitle, textX, 46);
    doc.fillColor('#64748b').fontSize(8).text(`Statement Ref: ${reportNumber}`, textX, 60);

    const dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    const exportedDate = expenses[0]?.exported_at
      ? new Date(expenses[0].exported_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
      : dateStr;
    const headerDateText = isReprint ? `Exported: ${exportedDate} (Re-print)` : `Exported: ${exportedDate}`;
    doc.fillColor('#334155').fontSize(8.5).font('Helvetica-Bold').text(headerDateText, doc.page.width - 220, 28, { align: 'right', width: 180 });
    doc.fillColor('#475569').font('Helvetica').text(`Vouchers: ${expenses.length}  |  Zoho Synced: ${syncedCount}/${expenses.length}`, doc.page.width - 220, 42, { align: 'right', width: 180 });

    // Divider line
    doc.moveTo(40, 86).lineTo(555, 86).stroke('#e2e8f0');

    // Summary Statistics Cards
    const cardY = 98;
    doc.rect(40, cardY, 175, 48).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#64748b').fontSize(8).font('Helvetica-Bold').text('TOTAL CLAIM EXPENDITURE', 50, cardY + 9);
    doc.fillColor('#0f172a').fontSize(14).font('Helvetica-Bold').text(`${currencyCode} ${totalAmount.toFixed(decimals)}`, 50, cardY + 23);

    doc.rect(225, cardY, 160, 48).fillAndStroke('#f0fdf4', '#bbf7d0');
    doc.fillColor('#166534').fontSize(8).font('Helvetica-Bold').text('ZOHO BOOKS SYNC STATUS', 235, cardY + 9);
    doc.fillColor('#14532d').fontSize(12).font('Helvetica-Bold').text(`${syncedCount} of ${expenses.length} Synced`, 235, cardY + 24);

    doc.rect(395, cardY, 160, 48).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#64748b').fontSize(8).font('Helvetica-Bold').text('ACCOUNT HOLDER', 405, cardY + 9);
    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold').text(claimName, 405, cardY + 24, { width: 140, ellipsis: true });

    // Table Header
    let currentY = 166;
    const colX = {
      date: 40,
      invoice: 98,
      project: 168,
      notes: 266,
      zoho: 410,
      amount: 475
    };

    const drawTableHeader = (y) => {
      doc.rect(40, y, 515, 22).fill('#0f172a');
      doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
      doc.text('DATE', colX.date + 4, y + 7);
      doc.text('INV / REF', colX.invoice, y + 7);
      doc.text('PROJECT', colX.project, y + 7);
      doc.text('DESCRIPTION', colX.notes, y + 7);
      doc.text('ZOHO REF', colX.zoho, y + 7);
      doc.text(`AMOUNT (${currencyCode})`, colX.amount, y + 7, { width: 76, align: 'right' });
    };

    drawTableHeader(currentY);
    currentY += 24;

    // Table Rows
    doc.font('Helvetica').fontSize(8);
    for (let i = 0; i < expenses.length; i++) {
      const exp = expenses[i];

      if (currentY > 735) {
        doc.addPage();
        currentY = 46;
        drawTableHeader(currentY);
        currentY += 24;
        doc.font('Helvetica').fontSize(8);
      }

      if (i % 2 === 1) {
        doc.rect(40, currentY - 2, 515, 20).fill('#f8fafc');
      }

      const zohoRef = (exp.zoho_journal_number && exp.zoho_journal_number !== 'N/A')
        ? `#${exp.zoho_journal_number}`
        : (exp.zoho_journal_id ? `...${String(exp.zoho_journal_id).slice(-7)}` : 'Pending');

      doc.fillColor('#334155').font('Helvetica').fontSize(7.5);
      doc.text(exp.expense_date || '—', colX.date + 4, currentY + 3, { width: 54 });
      doc.text(exp.invoice_number || '—', colX.invoice, currentY + 3, { width: 66, ellipsis: true });
      doc.text(exp.project_name || 'General', colX.project, currentY + 3, { width: 94, ellipsis: true });
      doc.text(exp.description || '', colX.notes, currentY + 3, { width: 140, ellipsis: true });
      doc.fillColor(exp.sync_status === 'synced' ? '#166534' : '#92400e');
      doc.text(zohoRef, colX.zoho, currentY + 3, { width: 62, ellipsis: true });

      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8);
      doc.text(`${parseFloat(exp.amount || 0).toFixed(decimals)}`, colX.amount, currentY + 3, { width: 76, align: 'right' });

      currentY += 21;
    }

    // Grand Total Bar
    if (currentY > 730) {
      doc.addPage();
      currentY = 50;
    }
    doc.rect(40, currentY + 2, 515, 26).fill('#e2e8f0');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
    doc.text('TOTAL CLAIM EXPENSES', 50, currentY + 10);
    doc.text(`${currencyCode} ${totalAmount.toFixed(decimals)}`, colX.amount, currentY + 10, { width: 76, align: 'right' });

    currentY += 65;
    if (currentY + 55 > 750) {
      doc.addPage();
      currentY = 60;
    }

    // Signature Block
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
    doc.moveTo(85, currentY + 36).lineTo(245, currentY + 36).stroke('#334155');
    doc.text('Employee Signature', 85, currentY + 42, { width: 160, align: 'center' });

    doc.moveTo(345, currentY + 36).lineTo(505, currentY + 36).stroke('#334155');
    doc.text('Authorised By Signature', 345, currentY + 42, { width: 160, align: 'center' });

    // Footer on all pages
    const pages = doc.bufferedPageRange();
    for (let p = 0; p < pages.count; p++) {
      doc.switchToPage(p);
      doc.fillColor('#94a3b8').fontSize(7).font('Helvetica');
      doc.text(
        `Page ${p + 1} of ${pages.count}  •  ${companyName}  •  Export-Synced Petty Cash Statement (${reportNumber})`,
        40,
        doc.page.height - 28,
        { align: 'center', width: doc.page.width - 80 }
      );
    }

    doc.end();
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

router.get('/export/pdf', handlePdfExport);
router.post('/export/pdf', handlePdfExport);

module.exports = router;
