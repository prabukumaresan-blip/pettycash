const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { db, supabase, isLiveSupabase, DEFAULT_COMPANY_ID } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');

// Setup local uploads storage directory as reliable fallback
const UPLOAD_DIR = process.env.VERCEL === '1'
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, '../../uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  } catch (e) {
    console.warn('Could not create upload directory:', e.message);
  }
}

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

// Helper: Upload file buffer to Supabase Storage or local disk
async function uploadReceiptFile(file) {
  const ext = path.extname(file.originalname) || '.jpg';
  const fileName = `receipt_${Date.now()}_${uuidv4().substring(0, 6)}${ext}`;

  if (isLiveSupabase && supabase) {
    try {
      const { data, error } = await supabase.storage
        .from('receipts')
        .upload(fileName, file.buffer, {
          contentType: file.mimetype,
          upsert: true
        });

      if (!error && data) {
        const { data: publicUrlData } = supabase.storage
          .from('receipts')
          .getPublicUrl(fileName);
        return {
          url: publicUrlData.publicUrl,
          fileName
        };
      }
    } catch (sErr) {
      console.warn('⚠️ Supabase storage upload fallback to local:', sErr.message);
    }
  }

  const localPath = path.join(UPLOAD_DIR, fileName);
  fs.writeFileSync(localPath, file.buffer);
  return {
    url: `/uploads/${fileName}`,
    fileName
  };
}

// GET all expenses for the active company (pure fast DB read — NEVER auto-pushes or auto-pulls Zoho expenses!)
router.get('/', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');

  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    let effectiveEmployeeId = req.query.employee_id;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      effectiveEmployeeId = req.user.id;
    }

    const filters = {
      company_id: cid,
      employee_id: effectiveEmployeeId,
      project_id: req.query.project_id,
      start_date: req.query.start_date,
      end_date: req.query.end_date,
      search: req.query.search,
      added_to_report: req.query.added_to_report,
      is_exported: req.query.is_exported
    };

    const expenses = await db.getExpenses(filters);
    res.json({ success: true, company_id: cid, expenses });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET single expense in the active company
router.get('/:id', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const expense = await db.getExpenseById(req.params.id, cid);
    if (!expense) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && expense.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only view your own expenses' });
    }
    res.json({ success: true, expense });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Upload receipt attachment directly
router.post('/upload-receipt', upload.single('receipt'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No image or PDF file uploaded' });
    }
    const uploaded = await uploadReceiptFile(req.file);
    res.json({ success: true, ...uploaded });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Create new expense as LOCAL DRAFT ONLY for the active company.
// Export-Gated Sync Rule: NEVER pushes to Zoho Books on creation. Syncs ONLY at export time!
router.post('/', upload.single('receipt'), async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const {
      expense_date = new Date().toISOString().split('T')[0],
      amount,
      description,
      project_id,
      project_name,
      customer_id,
      customer_name,
      invoice_number
    } = req.body;

    let employee_id = req.body.employee_id;
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee') {
      employee_id = req.user.id;
    }

    const parsedAmount = parseFloat(amount);
    if (!employee_id || isNaN(parsedAmount) || parsedAmount <= 0 || !description || !description.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Employee, valid amount (> 0), and description are required'
      });
    }

    const employee = await db.getEmployeeById(employee_id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const empCompanyId = employee.company_id || DEFAULT_COMPANY_ID;
    if (!employee.is_super_admin && empCompanyId !== cid) {
      return res.status(403).json({
        success: false,
        error: 'Selected employee does not belong to the active company.'
      });
    }

    let receiptUrl = req.body.receipt_url || null;
    let receiptFileName = req.body.receipt_file_name || null;

    if (req.file) {
      const uploadRes = await uploadReceiptFile(req.file);
      receiptUrl = uploadRes.url;
      receiptFileName = uploadRes.fileName;
    }

    // Lock Expense Account strictly to the active company's default "Other Expenses" account
    const defaultExpAcc = await zohoBooksService.resolveDefaultExpenseAccountId(cid);
    const isAddedToReport = req.body.added_to_report === true || req.body.added_to_report === 'true';

    // Ensure project_name & customer fields are synced with the company's Zoho projects cache
    let resolvedProjectId = project_id || null;
    let resolvedProjectName = project_name || null;
    let resolvedCustomerId = customer_id || null;
    let resolvedCustomerName = customer_name || null;
    if (resolvedProjectId) {
      const allProjects = await db.getZohoProjects(cid);
      const matchedProj = (allProjects || []).find(p => String(p.project_id) === String(resolvedProjectId));
      if (matchedProj) {
        resolvedProjectName = matchedProj.project_name || resolvedProjectName;
        resolvedCustomerId = matchedProj.customer_id || resolvedCustomerId;
        resolvedCustomerName = matchedProj.customer_name || resolvedCustomerName;
      }
    }

    const newExpense = {
      id: 'exp-' + uuidv4().substring(0, 8),
      company_id: cid,
      employee_id,
      employee_name: employee.name,
      expense_date,
      amount: parsedAmount,
      category_id: defaultExpAcc.account_id || '',
      category_name: defaultExpAcc.account_name || 'Other Expenses',
      paid_through_account_id: employee.petty_cash_account_id || null,
      paid_through_account_name: employee.petty_cash_account_name || `Petty Cash - ${employee.name}`,
      description: description.trim(),
      project_id: resolvedProjectId,
      project_name: resolvedProjectName,
      customer_id: resolvedCustomerId,
      customer_name: resolvedCustomerName,
      invoice_number: invoice_number ? String(invoice_number).trim() : null,
      cost_center: null,
      receipt_url: receiptUrl,
      receipt_file_name: receiptFileName,
      zoho_journal_id: null,
      zoho_journal_number: null,
      sync_status: 'pending', // Local draft — NOT synced to Zoho Books until exported!
      sync_error: null,
      last_synced_at: null,
      added_to_report: isAddedToReport,
      added_to_report_at: isAddedToReport ? new Date().toISOString() : null,
      is_exported: false,
      exported_at: null,
      report_id: null,
      recall_status: null,
      created_by: req.user?.name || employee.name
    };

    // Save locally only — zero Zoho Books API calls!
    const savedExpense = await db.saveExpense(newExpense);
    const updatedEmployee = await db.getEmployeeById(employee_id);

    return res.status(201).json({
      success: true,
      expense: savedExpense,
      employee_balance: updatedEmployee ? updatedEmployee.available_balance : null,
      zoho_balance: updatedEmployee ? updatedEmployee.zoho_balance : null,
      pending_export_total: updatedEmployee ? updatedEmployee.pending_export_total : null,
      synced: false,
      message: 'Expense saved as local draft. It will sync to Zoho Books when exported.'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT Update expense (LOCAL ONLY — NEVER pushes to Zoho Books until exported!)
router.put('/:id', upload.single('receipt'), async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const existing = await db.getExpenseById(req.params.id, cid);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && existing.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only modify your own expenses' });
    }

    if (existing.is_exported) {
      return res.status(403).json({
        success: false,
        error: 'This expense is locked in an exported statement. Recall / unlock it first before editing.'
      });
    }

    const updates = { ...existing, company_id: existing.company_id || cid };
    // Expense Account (category_id / category_name) is intentionally excluded so it cannot be changed
    const editableFields = [
      'expense_date', 'description',
      'project_id', 'project_name', 'customer_id', 'customer_name',
      'invoice_number', 'cost_center', 'receipt_url', 'receipt_file_name'
    ];
    editableFields.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field] === '' ? null : req.body[field];
      }
    });

    const defaultExpAcc = await zohoBooksService.resolveDefaultExpenseAccountId(cid);
    updates.category_id = defaultExpAcc.account_id || existing.category_id || '';
    updates.category_name = defaultExpAcc.account_name || existing.category_name || 'Other Expenses';

    // Guarantee project_id, project_name, customer_id, and customer_name stay consistent
    if (req.body.project_id !== undefined) {
      if (!updates.project_id) {
        updates.project_id = null;
        updates.project_name = null;
        updates.customer_id = null;
        updates.customer_name = null;
      } else {
        const allProjects = await db.getZohoProjects(cid);
        const matchedProj = (allProjects || []).find(p => String(p.project_id) === String(updates.project_id));
        if (matchedProj) {
          updates.project_name = matchedProj.project_name || updates.project_name;
          updates.customer_id = matchedProj.customer_id || null;
          updates.customer_name = matchedProj.customer_name || null;
        }
      }
    }

    if (req.body.amount !== undefined) {
      const parsedAmount = parseFloat(req.body.amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        return res.status(400).json({ success: false, error: 'Amount must be greater than 0' });
      }
      updates.amount = parsedAmount;
    }

    if (req.file) {
      const uploadRes = await uploadReceiptFile(req.file);
      updates.receipt_url = uploadRes.url;
      updates.receipt_file_name = uploadRes.fileName;
    }

    if (req.body.added_to_report !== undefined) {
      updates.added_to_report = req.body.added_to_report === true || req.body.added_to_report === 'true';
      if (updates.added_to_report && !updates.added_to_report_at) {
        updates.added_to_report_at = new Date().toISOString();
      } else if (!updates.added_to_report) {
        updates.added_to_report_at = null;
      }
    }

    // Mark as needing sync on next export (if it already had a zoho_journal_id from recall, export will PUT to Zoho!)
    updates.sync_status = 'pending';
    updates.sync_error = null;

    const saved = await db.saveExpense(updates);
    const updatedEmployee = await db.getEmployeeById(existing.employee_id);

    res.json({
      success: true,
      expense: saved,
      employee_balance: updatedEmployee ? updatedEmployee.available_balance : null,
      zoho_balance: updatedEmployee ? updatedEmployee.zoho_balance : null,
      pending_export_total: updatedEmployee ? updatedEmployee.pending_export_total : null,
      message: saved.zoho_journal_id
        ? 'Expense updated locally. Changes will update Zoho Books when re-exported.'
        : 'Draft expense updated locally.'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE Expense (scoped to active company)
// - Draft (no zoho_journal_id): pure local delete, ZERO Zoho Books API calls!
// - Exported: locked (403) until recalled by Admin.
// - Recalled previously-synced (has zoho_journal_id, is_exported=false): deletes in company's Zoho Books and locally.
router.delete('/:id', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const passedId = req.params.id;
    const expense = await db.getExpenseById(passedId, cid);

    if (!expense) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    if (expense.is_exported) {
      return res.status(403).json({
        success: false,
        error: 'Exported expense logs are locked in official reports and cannot be deleted. Recall the expense first (Admin) or delete it in Zoho Books.'
      });
    }

    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && expense.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only delete your own expenses' });
    }

    const zohoId = expense.zoho_journal_id || null;
    const expCompanyId = expense.company_id || cid;

    // Only call Zoho Books DELETE if this expense was previously synced to Zoho (e.g. recalled or legacy synced)
    if (zohoId) {
      try {
        await zohoBooksService.deleteExpenseJournal(expCompanyId, zohoId);
      } catch (zErr) {
        const errMsg = (zErr.message || '').toLowerCase();
        if (!errMsg.includes('does not exist') && !errMsg.includes('not found') && !errMsg.includes('404') && !errMsg.includes('1002')) {
          return res.status(400).json({
            success: false,
            error: `Could not delete previously synced expense in Zoho Books: ${zErr.message}`
          });
        }
      }
    }

    await db.deleteExpense(expense.id);

    // If it was in Zoho, refresh live Zoho balance; otherwise db.deleteExpense already recomputed available_balance
    if (zohoId && expense.employee_id) {
      const emp = await db.getEmployeeById(expense.employee_id);
      if (emp && emp.petty_cash_account_id) {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(expCompanyId, emp.petty_cash_account_id, true);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeZohoBalance(emp.id, liveBal);
          }
        } catch {}
      }
    }

    const updatedEmployee = expense.employee_id ? await db.getEmployeeById(expense.employee_id) : null;

    res.json({
      success: true,
      message: zohoId
        ? 'Previously synced expense removed from Zoho Books and local records.'
        : 'Local draft expense deleted.',
      deleted_id: expense.id,
      zoho_journal_id: zohoId,
      employee_balance: updatedEmployee ? updatedEmployee.available_balance : null,
      zoho_balance: updatedEmployee ? updatedEmployee.zoho_balance : null,
      pending_export_total: updatedEmployee ? updatedEmployee.pending_export_total : null
    });
  } catch (err) {
    console.error('DELETE /api/expenses/:id error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Disabled single-expense pre-export sync endpoint — enforce strict Export-Gated Sync policy!
router.post('/:id/retry-sync', async (req, res) => {
  return res.status(400).json({
    success: false,
    error: 'Direct pre-export sync is disabled. Expenses are synced to Zoho Books strictly at the time of Export.'
  });
});

// POST /api/expenses/report-status - Bulk stage or unstage expenses for export (LOCAL ONLY)
router.post('/report-status', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const { expense_ids, added_to_report } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'expense_ids array is required' });
    }

    const isAdded = Boolean(added_to_report);
    const updated = [];
    const nowIso = new Date().toISOString();

    for (const id of expense_ids) {
      const exp = await db.getExpenseById(id, cid);
      if (!exp) continue;
      if (exp.is_exported) continue;

      if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
        const nameMatches = req.user.name && exp.employee_name &&
          req.user.name.toLowerCase().trim() === exp.employee_name.toLowerCase().trim();
        if (!nameMatches) continue;
      }

      exp.added_to_report = isAdded;
      exp.added_to_report_at = isAdded ? nowIso : null;
      const saved = await db.saveExpense(exp);
      updated.push(saved);
    }

    res.json({
      success: true,
      updated_count: updated.length,
      expenses: updated,
      message: isAdded
        ? `Staged ${updated.length} expense(s) for export (not yet synced to Zoho Books)`
        : `Moved ${updated.length} expense(s) back to drafts`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PATCH /api/expenses/:id/report-status - Single expense stage/unstage toggle
router.patch('/:id/report-status', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const exp = await db.getExpenseById(req.params.id, cid);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (req.user && !req.user.is_super_admin && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }
    if (exp.is_exported) {
      return res.status(403).json({
        success: false,
        error: 'This expense is already exported and locked.'
      });
    }

    const isAdded = req.body.added_to_report !== undefined ? Boolean(req.body.added_to_report) : !exp.added_to_report;
    exp.added_to_report = isAdded;
    exp.added_to_report_at = isAdded ? new Date().toISOString() : null;
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      expense: saved,
      message: isAdded ? 'Expense staged for export' : 'Expense returned to drafts'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/request-recall - Request or directly unlock an exported expense
router.post('/:id/request-recall', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const exp = await db.getExpenseById(req.params.id, cid);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (!exp.is_exported) {
      return res.status(400).json({ success: false, error: 'Expense has not been exported yet' });
    }

    const isAdmin = req.user && (req.user.role === 'admin' || req.user.is_super_admin);

    if (isAdmin) {
      exp.is_exported = false;
      exp.exported_at = null;
      exp.added_to_report = false;
      exp.added_to_report_at = null;
      exp.recall_status = 'approved';
      exp.recall_reason = req.body.reason || 'Admin direct recall';
      exp.recall_reviewed_by = req.user.name || 'Admin';
      exp.recall_reviewed_at = new Date().toISOString();
      const saved = await db.saveExpense(exp);
      return res.json({
        success: true,
        message: 'Expense unlocked by Administrator. Edit locally and re-export to update Zoho Books.',
        expense: saved
      });
    }

    if (req.user && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only recall your own expenses' });
    }

    exp.recall_status = 'pending';
    exp.recall_reason = req.body.reason || '';
    exp.recall_requested_at = new Date().toISOString();
    exp.recall_requested_by = req.user?.name || req.user?.id || 'Employee';
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Recall request submitted. Waiting for Administrator approval.',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/approve-recall - Admin approves recall and unlocks expense
router.post('/:id/approve-recall', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (!req.user || (req.user.role !== 'admin' && !req.user.is_super_admin)) {
      return res.status(403).json({
        success: false,
        error: 'Administrator permissions required to approve expense recall.'
      });
    }

    const exp = await db.getExpenseById(req.params.id, cid);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    exp.is_exported = false;
    exp.exported_at = null;
    exp.added_to_report = false;
    exp.added_to_report_at = null;
    exp.recall_status = 'approved';
    exp.recall_reviewed_by = req.user.name || 'Admin';
    exp.recall_reviewed_at = new Date().toISOString();
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Recall approved. Expense unlocked for local editing (re-export to update Zoho Books).',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/reject-recall - Admin rejects recall request
router.post('/:id/reject-recall', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    if (!req.user || (req.user.role !== 'admin' && !req.user.is_super_admin)) {
      return res.status(403).json({
        success: false,
        error: 'Administrator permissions required to reject expense recall.'
      });
    }

    const exp = await db.getExpenseById(req.params.id, cid);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    exp.recall_status = 'rejected';
    exp.recall_reviewed_by = req.user.name || 'Admin';
    exp.recall_reviewed_at = new Date().toISOString();
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Recall request rejected. Expense remains locked.',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/bulk-recall
router.post('/bulk-recall', async (req, res) => {
  try {
    const cid = req.companyId || DEFAULT_COMPANY_ID;
    const { expense_ids, action, reason } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'expense_ids array is required' });
    }

    const isAdmin = req.user && (req.user.role === 'admin' || req.user.is_super_admin);
    if ((action === 'approve' || action === 'reject') && !isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator permissions required' });
    }

    const updated = [];
    const now = new Date().toISOString();

    for (const id of expense_ids) {
      const exp = await db.getExpenseById(id, cid);
      if (!exp) continue;

      if (action === 'approve' || (action !== 'reject' && isAdmin)) {
        exp.is_exported = false;
        exp.exported_at = null;
        exp.added_to_report = false;
        exp.added_to_report_at = null;
        exp.recall_status = 'approved';
        exp.recall_reviewed_by = req.user?.name || 'Admin';
        exp.recall_reviewed_at = now;
      } else if (action === 'reject') {
        exp.recall_status = 'rejected';
        exp.recall_reviewed_by = req.user?.name || 'Admin';
        exp.recall_reviewed_at = now;
      } else {
        if (exp.employee_id !== req.user?.id) continue;
        exp.recall_status = 'pending';
        exp.recall_reason = reason || '';
        exp.recall_requested_at = now;
        exp.recall_requested_by = req.user?.name || 'Employee';
      }

      const saved = await db.saveExpense(exp);
      updated.push(saved);
    }

    res.json({
      success: true,
      updated_count: updated.length,
      expenses: updated,
      message: `Processed recall for ${updated.length} expense(s)`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
