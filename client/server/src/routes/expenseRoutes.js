const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { db, supabase, isLiveSupabase } = require('../config/supabase');
const zohoBooksService = require('../services/zohoBooksService');
const syncService = require('../services/syncService');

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

  // Local storage fallback
  const localPath = path.join(UPLOAD_DIR, fileName);
  fs.writeFileSync(localPath, file.buffer);
  return {
    url: `/uploads/${fileName}`,
    fileName
  };
}

let lastZohoSyncTime = 0;
let isZohoSyncing = false;

// GET all expenses with optional filters
router.get('/', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');

  try {
    let effectiveEmployeeId = req.query.employee_id;
    if (req.user && req.user.role === 'employee') {
      effectiveEmployeeId = req.user.id;
    }

    const filters = {
      employee_id: effectiveEmployeeId,
      project_id: req.query.project_id,
      start_date: req.query.start_date,
      end_date: req.query.end_date,
      search: req.query.search
    };

    let expenses = await db.getExpenses(filters);

    const now = Date.now();
    // Explicit manual refresh: bounded with 2.5s safety race so it never blocks or hangs
    if (req.query.refresh === 'true' && !isZohoSyncing) {
      isZohoSyncing = true;
      try {
        await Promise.race([
          zohoBooksService.syncExpensesFromZoho(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Sync timeout')), 2500))
        ]);
        lastZohoSyncTime = Date.now();
        expenses = await db.getExpenses(filters);
      } catch (zErr) {
        console.warn('Real-time expenses sync notice:', zErr.message);
      } finally {
        isZohoSyncing = false;
      }
    } else if (((now - lastZohoSyncTime > 180000) || expenses.length === 0) && !isZohoSyncing) {
      // Non-blocking background sync: serve current cached expenses immediately in milliseconds
      isZohoSyncing = true;
      lastZohoSyncTime = now;
      setImmediate(async () => {
        try {
          await zohoBooksService.syncExpensesFromZoho();
        } catch (zErr) {
          console.warn('Background expenses sync notice:', zErr.message);
        } finally {
          isZohoSyncing = false;
        }
      });
    }

    // Automatically trigger async background sync if any expenses are pending/failed
    if (expenses.some(e => e.sync_status === 'pending' || e.sync_status === 'failed')) {
      setImmediate(() => {
        syncService.syncPendingExpenses().catch(() => {});
      });
    }

    res.json({ success: true, expenses });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET single expense
router.get('/:id', async (req, res) => {
  try {
    const expense = await db.getExpenseById(req.params.id);
    if (!expense) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (req.user && req.user.role === 'employee' && expense.employee_id !== req.user.id) {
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
      return res.status(400).json({ success: false, error: 'No image file uploaded' });
    }
    const uploaded = await uploadReceiptFile(req.file);
    res.json({ success: true, ...uploaded });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Create new expense and auto-sync to Zoho Books Journal Entry
router.post('/', upload.single('receipt'), async (req, res) => {
  try {
    const {
      expense_date = new Date().toISOString().split('T')[0],
      amount,
      category_id,
      category_name,
      description,
      project_id,
      project_name,
      customer_id,
      customer_name,
      invoice_number
    } = req.body;

    let employee_id = req.body.employee_id;
    if (req.user && req.user.role === 'employee') {
      employee_id = req.user.id;
    }

    if (!employee_id || !amount || !description) {
      return res.status(400).json({
        success: false,
        error: 'Employee, amount, and description are required'
      });
    }

    let employee = await db.getEmployeeById(employee_id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    // Auto-normalize Shaibani petty cash account if unset or set to obsolete ID
    if (employee.email === 'shaibani@company.com' || (employee.name && employee.name.toLowerCase().includes('shaibani'))) {
      if (!employee.petty_cash_account_id || employee.petty_cash_account_id === '3095712000009241002') {
        employee.petty_cash_account_id = '3095712000008522002';
        employee.petty_cash_account_name = 'Ibrahim AL Shaibani';
        await db.saveEmployee(employee);
      }
    }

    let receiptUrl = req.body.receipt_url || null;
    let receiptFileName = req.body.receipt_file_name || null;

    if (req.file) {
      const uploadRes = await uploadReceiptFile(req.file);
      receiptUrl = uploadRes.url;
      receiptFileName = uploadRes.fileName;
    }

    const isAddedToReport = req.body.added_to_report === true || req.body.added_to_report === 'true';

    const newExpense = {
      id: 'exp-' + uuidv4().substring(0, 8),
      employee_id,
      employee_name: employee.name,
      expense_date,
      amount: parseFloat(amount),
      category_id: category_id || '3095712000000000460',
      category_name: category_name || 'Other Expenses',
      paid_through_account_id: employee.petty_cash_account_id || null,
      paid_through_account_name: employee.petty_cash_account_name || `Petty Cash - ${employee.name}`,
      description,
      project_id: project_id || null,
      project_name: project_name || null,
      customer_id: customer_id || null,
      customer_name: customer_name || null,
      invoice_number: invoice_number ? String(invoice_number).trim() : null,
      cost_center: null,
      receipt_url: receiptUrl,
      receipt_file_name: receiptFileName,
      zoho_journal_id: null,
      zoho_journal_number: null,
      sync_status: 'pending',
      sync_error: null,
      last_synced_at: null,
      added_to_report: isAddedToReport,
      added_to_report_at: isAddedToReport ? new Date().toISOString() : null,
      created_by: employee.name
    };

    // 1. Save locally first to guarantee zero data loss
    let savedExpense = await db.saveExpense(newExpense);

    // 2. Update employee balance immediately
    try {
      const currentBal = parseFloat(employee.current_balance || 0);
      const newBal = currentBal - parseFloat(amount);
      await db.updateEmployeeBalance(employee_id, newBal);
    } catch (balErr) {
      console.warn('Balance deduction notice:', balErr.message);
    }

    // 3. Attempt immediate Zoho Books Expense creation with a 12-second safety race
    try {
      const syncPromise = zohoBooksService.createExpenseJournal(newExpense, employee);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Zoho API response deferred to background')), 12000)
      );

      const journalRes = await Promise.race([syncPromise, timeoutPromise]);
      savedExpense.zoho_journal_id = journalRes.zoho_journal_id;
      savedExpense.zoho_journal_number = journalRes.zoho_journal_number;
      savedExpense.sync_status = 'synced';
      savedExpense.last_synced_at = new Date().toISOString();
      savedExpense.sync_error = null;
      savedExpense = await db.saveExpense(savedExpense);
    } catch (zErr) {
      console.warn('⚠️ Zoho Expense creation deferred to background sync:', zErr.message);
      savedExpense.sync_status = 'pending';
      savedExpense.sync_error = zErr.message;
      savedExpense = await db.saveExpense(savedExpense);

      // Trigger background sync worker asynchronously
      setTimeout(() => {
        syncService.syncPendingExpenses().catch((retryErr) => {
          console.warn('Background sync notice:', retryErr.message);
        });
      }, 1000);
    }

    const updatedEmployee = await db.getEmployeeById(employee_id);

    return res.status(201).json({
      success: true,
      expense: savedExpense,
      employee_balance: updatedEmployee ? updatedEmployee.current_balance : (parseFloat(employee.current_balance || 0) - parseFloat(amount)),
      synced: savedExpense.sync_status === 'synced'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT Update expense
router.put('/:id', upload.single('receipt'), async (req, res) => {
  try {
    const existing = await db.getExpenseById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    if (req.user && req.user.role === 'employee' && existing.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only modify your own expenses' });
    }

    if (existing.is_exported && (!req.user || req.user.role !== 'admin')) {
      return res.status(403).json({ success: false, error: 'Access denied: This expense has been exported in an official report. Only an Administrator can edit it.' });
    }

    const employee = await db.getEmployeeById(existing.employee_id);
    const updates = { ...existing, ...req.body };

    if (req.file) {
      const uploadRes = await uploadReceiptFile(req.file);
      updates.receipt_url = uploadRes.url;
      updates.receipt_file_name = uploadRes.fileName;
    }

    if (updates.amount) {
      updates.amount = parseFloat(updates.amount);
    }

    if (req.body.added_to_report !== undefined) {
      updates.added_to_report = req.body.added_to_report === true || req.body.added_to_report === 'true';
      if (updates.added_to_report && !updates.added_to_report_at) {
        updates.added_to_report_at = new Date().toISOString();
      } else if (!updates.added_to_report) {
        updates.added_to_report_at = null;
      }
    }

    // Update in Zoho Books if previously synced or retry
    if (employee && employee.petty_cash_account_id) {
      try {
        const jRes = await zohoBooksService.updateExpenseJournal(updates, employee);
        updates.zoho_journal_id = jRes.zoho_journal_id;
        updates.zoho_journal_number = jRes.zoho_journal_number;
        updates.sync_status = 'synced';
        updates.sync_error = null;
        updates.last_synced_at = new Date().toISOString();

        // Update live balance
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(employee.petty_cash_account_id);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeBalance(existing.employee_id, liveBal);
          }
        } catch {}
      } catch (zErr) {
        updates.sync_status = 'failed';
        updates.sync_error = zErr.message;
      }
    }

    const saved = await db.saveExpense(updates);
    const updatedEmployee = await db.getEmployeeById(existing.employee_id);

    res.json({
      success: true,
      expense: saved,
      employee_balance: updatedEmployee.current_balance
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE Expense (and remove Zoho expense entry)
router.delete('/:id', async (req, res) => {
  try {
    const passedId = req.params.id;
    let zohoId = req.query.zoho_journal_id || req.body?.zoho_journal_id || null;

    let expense = await db.getExpenseById(passedId);
    if (!expense && zohoId) {
      expense = await db.getExpenseById(zohoId);
    }

    // AUDIT COMPLIANCE RULE:
    // After export, the expense log CANNOT be deleted from the petty cash app.
    // It can ONLY be deleted directly in Zoho Books!
    if ((expense && expense.is_exported) || req.query.is_exported === 'true' || req.body?.is_exported === true) {
      return res.status(403).json({
        success: false,
        error: 'Exported expense logs are locked in official reports and cannot be deleted from the petty cash app. To delete this expense, please delete it directly in Zoho Books.'
      });
    }

    // Employees can delete their own expenses (if unexported), and Admin can delete unexported expenses.
    if (req.user && req.user.role === 'employee' && expense && expense.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only delete your own expenses' });
    }

    // Identify Zoho Expense ID
    if (!zohoId && expense?.zoho_journal_id) {
      zohoId = expense.zoho_journal_id;
    }
    if (!zohoId && (passedId.startsWith('30957') || /^\d{15,20}$/.test(passedId))) {
      zohoId = passedId;
    }

    // If still no Zoho ID, search Zoho Books by reference number or invoice number
    if (!zohoId && passedId) {
      try {
        const refSearch = passedId.startsWith('PCA-') ? passedId : `PCA-${passedId}`;
        const searchRes = await zohoBooksService.makeApiRequest('/expenses', 'GET', null, {
          reference_number: refSearch
        });
        if (searchRes && Array.isArray(searchRes.expenses) && searchRes.expenses.length > 0) {
          zohoId = searchRes.expenses[0].expense_id;
        }
      } catch (sErr) {
        console.warn('⚠️ Could not lookup expense in Zoho Books by ref:', sErr.message);
      }
    }

    // Delete in Zoho Books first if synced
    if (zohoId) {
      try {
        console.log(`🗑️ Deleting expense ${zohoId} from Zoho Books...`);
        await zohoBooksService.deleteExpenseJournal(zohoId);
      } catch (zErr) {
        const errMsg = (zErr.message || '').toLowerCase();
        // If not found in Zoho, it's already deleted in Zoho so proceed
        if (!errMsg.includes('does not exist') && !errMsg.includes('not found') && !errMsg.includes('404') && !errMsg.includes('1002')) {
          console.error('❌ Failed to delete expense in Zoho Books:', zErr.message);
          return res.status(400).json({
            success: false,
            error: `Failed to delete expense in Zoho Books: ${zErr.message}`
          });
        }
      }
    }

    // Delete locally and record in deleted_expense_ids
    await db.deleteExpense(passedId);
    if (zohoId && String(zohoId) !== String(passedId)) {
      await db.deleteExpense(zohoId);
    }
    if (expense?.id && String(expense.id) !== String(passedId)) {
      await db.deleteExpense(expense.id);
    }

    // Restore employee petty cash balance
    const empId = expense?.employee_id || (req.user?.role === 'employee' ? req.user.id : null);
    let updatedEmployee = null;
    if (empId) {
      const employee = await db.getEmployeeById(empId);
      if (employee && employee.petty_cash_account_id) {
        try {
          const liveBal = await zohoBooksService.getPettyCashBalance(employee.petty_cash_account_id, true);
          if (typeof liveBal === 'number') {
            await db.updateEmployeeBalance(employee.id, liveBal);
          }
        } catch {}
      }
      updatedEmployee = await db.getEmployeeById(empId);
    }

    res.json({
      success: true,
      message: 'Expense deleted in Zoho Books and cash balance restored',
      deleted_id: passedId,
      zoho_journal_id: zohoId,
      employee_balance: updatedEmployee ? updatedEmployee.current_balance : null
    });
  } catch (err) {
    console.error('DELETE /api/expenses/:id error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST Retry Zoho sync for an expense
router.post('/:id/retry-sync', async (req, res) => {
  try {
    const expense = await db.getExpenseById(req.params.id);
    if (!expense) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    const employee = await db.getEmployeeById(expense.employee_id);
    if (!employee) {
      return res.status(404).json({ success: false, error: 'Employee not found' });
    }

    const journalRes = await zohoBooksService.createExpenseJournal(expense, employee);
    expense.zoho_journal_id = journalRes.zoho_journal_id;
    expense.zoho_journal_number = journalRes.zoho_journal_number;
    expense.sync_status = 'synced';
    expense.sync_error = null;
    expense.last_synced_at = new Date().toISOString();

    if (employee.petty_cash_account_id) {
      try {
        const liveBal = await zohoBooksService.getPettyCashBalance(employee.petty_cash_account_id);
        if (typeof liveBal === 'number') {
          await db.updateEmployeeBalance(employee.id, liveBal);
        }
      } catch {}
    }

    const saved = await db.saveExpense(expense);
    res.json({ success: true, expense: saved, message: 'Expense synced with Zoho Books' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/report-status - Bulk add or remove expenses from report
router.post('/report-status', async (req, res) => {
  try {
    const { expense_ids, added_to_report } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'expense_ids array is required' });
    }

    const isAdded = Boolean(added_to_report);
    const updated = [];

    for (const id of expense_ids) {
      let exp = await db.getExpenseById(id);
      if (!exp) {
        const all = await db.getExpenses({});
        exp = all.find(e => String(e.id) === String(id) || (e.zoho_journal_id && String(e.zoho_journal_id) === String(id)));
      }
      if (exp) {
        if (req.user && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
          const nameMatches = req.user.name && exp.employee_name && 
            req.user.name.toLowerCase().trim() === exp.employee_name.toLowerCase().trim();
          if (!nameMatches) {
            continue;
          }
        }
        exp.added_to_report = isAdded;
        exp.added_to_report_at = isAdded ? new Date().toISOString() : null;
        const saved = await db.saveExpense(exp);
        updated.push(saved);
      }
    }

    res.json({
      success: true,
      updated_count: updated.length,
      expenses: updated,
      message: isAdded
        ? `Successfully added ${updated.length} expense(s) to the Expense Report`
        : `Successfully removed ${updated.length} expense(s) from the Expense Report`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PATCH /api/expenses/:id/report-status - Single expense report status toggle
router.patch('/:id/report-status', async (req, res) => {
  try {
    const exp = await db.getExpenseById(req.params.id);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (req.user && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
      const nameMatches = req.user.name && exp.employee_name && 
        req.user.name.toLowerCase().trim() === exp.employee_name.toLowerCase().trim();
      if (!nameMatches) {
        return res.status(403).json({ success: false, error: 'Access denied' });
      }
    }

    const isAdded = req.body.added_to_report !== undefined ? Boolean(req.body.added_to_report) : !exp.added_to_report;

    if (exp.is_exported && !isAdded && (!req.user || req.user.role !== 'admin')) {
      return res.status(403).json({
        success: false,
        error: 'Access denied: This expense has been exported in an official report. Only an Administrator can remove it from reports.'
      });
    }

    exp.added_to_report = isAdded;
    exp.added_to_report_at = isAdded ? new Date().toISOString() : null;
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      expense: saved,
      message: isAdded ? 'Expense added to report' : 'Expense removed from report'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/request-recall - Request to call back an exported expense
router.post('/:id/request-recall', async (req, res) => {
  try {
    const exp = await db.getExpenseById(req.params.id);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }
    if (!exp.is_exported) {
      return res.status(400).json({ success: false, error: 'Expense has not been exported yet' });
    }

    const isAdmin = req.user && req.user.role === 'admin';

    // If Admin requests call back, directly unlock it immediately!
    if (isAdmin) {
      exp.is_exported = false;
      exp.exported_at = null;
      exp.recall_status = 'approved';
      exp.recall_reason = req.body.reason || 'Admin direct call back';
      exp.recall_reviewed_by = req.user.name || 'Admin';
      exp.recall_reviewed_at = new Date().toISOString();
      const saved = await db.saveExpense(exp);
      return res.json({
        success: true,
        message: 'Expense called back and unlocked from exported report by Administrator.',
        expense: saved
      });
    }

    // If Employee requests, verify ownership and set pending admin approval
    if (req.user && req.user.role === 'employee' && exp.employee_id !== req.user.id) {
      return res.status(403).json({ success: false, error: 'Access denied: You can only call back your own expenses' });
    }

    exp.recall_status = 'pending';
    exp.recall_reason = req.body.reason || '';
    exp.recall_requested_at = new Date().toISOString();
    exp.recall_requested_by = req.user?.name || req.user?.id || 'Employee';
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Call back request submitted. Waiting for Administrator approval.',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/approve-recall - Admin approves call back and unlocks expense
router.post('/:id/approve-recall', async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Administrator permissions required to approve expense call back.'
      });
    }

    const exp = await db.getExpenseById(req.params.id);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    exp.is_exported = false;
    exp.exported_at = null;
    exp.recall_status = 'approved';
    exp.recall_reviewed_by = req.user.name || 'Admin';
    exp.recall_reviewed_at = new Date().toISOString();
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Call back approved. Expense is now unlocked from the exported report and can be edited or deleted.',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/:id/reject-recall - Admin rejects call back request
router.post('/:id/reject-recall', async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Administrator permissions required to reject expense call back.'
      });
    }

    const exp = await db.getExpenseById(req.params.id);
    if (!exp) {
      return res.status(404).json({ success: false, error: 'Expense not found' });
    }

    exp.recall_status = 'rejected';
    exp.recall_reviewed_by = req.user.name || 'Admin';
    exp.recall_reviewed_at = new Date().toISOString();
    const saved = await db.saveExpense(exp);

    res.json({
      success: true,
      message: 'Call back request rejected. Expense remains locked.',
      expense: saved
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/expenses/bulk-recall - Bulk request or approve call back
router.post('/bulk-recall', async (req, res) => {
  try {
    const { expense_ids, action, reason } = req.body;
    if (!Array.isArray(expense_ids) || expense_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'expense_ids array is required' });
    }

    const isAdmin = req.user && req.user.role === 'admin';
    if ((action === 'approve' || action === 'reject') && !isAdmin) {
      return res.status(403).json({ success: false, error: 'Administrator permissions required' });
    }

    const updated = [];
    const now = new Date().toISOString();

    for (const id of expense_ids) {
      const exp = await db.getExpenseById(id);
      if (!exp) continue;

      if (action === 'approve') {
        exp.is_exported = false;
        exp.exported_at = null;
        exp.recall_status = 'approved';
        exp.recall_reviewed_by = req.user?.name || 'Admin';
        exp.recall_reviewed_at = now;
      } else if (action === 'reject') {
        exp.recall_status = 'rejected';
        exp.recall_reviewed_by = req.user?.name || 'Admin';
        exp.recall_reviewed_at = now;
      } else {
        // Request action
        if (isAdmin) {
          exp.is_exported = false;
          exp.exported_at = null;
          exp.recall_status = 'approved';
          exp.recall_reviewed_by = req.user?.name || 'Admin';
          exp.recall_reviewed_at = now;
        } else {
          if (exp.employee_id !== req.user?.id) continue;
          exp.recall_status = 'pending';
          exp.recall_reason = reason || '';
          exp.recall_requested_at = now;
          exp.recall_requested_by = req.user?.name || 'Employee';
        }
      }

      const saved = await db.saveExpense(exp);
      updated.push(saved);
    }

    res.json({
      success: true,
      updated_count: updated.length,
      expenses: updated,
      message: `Processed call back for ${updated.length} expense(s)`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
