const { db } = require('../config/supabase');
const zohoBooksService = require('./zohoBooksService');

/**
 * SyncService — Export-Gated Zoho Books Synchronization Architecture
 *
 * Core Rules:
 * 1. Draft / unexported expenses NEVER sync to Zoho Books automatically (no background cron pushing drafts).
 * 2. syncReferenceData() ONLY pulls read-only reference metadata from Zoho Books:
 *    Chart of Accounts, Projects, Contacts, and Live Zoho Closing Balances.
 * 3. syncExpensesForExport() is the SINGLE gateway that writes expenses to Zoho Books,
 *    executed exclusively when the user exports expenses into an official statement.
 */
class SyncService {
  constructor() {
    this.isSyncingRefData = false;
    this.activeExportIds = new Set();
  }

  init() {
    // Intentionally NO background cron pushing draft expenses or pulling Zoho expenses.
    // All expense synchronization is strictly export-gated.
    console.log('✅ Export-Gated Zoho Books Sync active (expenses sync strictly at export time)');
  }

  // Refresh read-only Zoho Books reference data (Chart of Accounts, Projects, Contacts, Live Zoho Balances)
  // NEVER pushes unexported expenses and NEVER overwrites/deletes local draft expenses.
  async syncReferenceData() {
    if (this.isSyncingRefData) {
      return { in_progress: true, message: 'Reference data sync already in progress' };
    }

    this.isSyncingRefData = true;
    const summary = {
      started_at: new Date().toISOString(),
      mode: 'export_gated_reference_only',
      coa_synced: 0,
      projects_synced: 0,
      contacts_synced: 0,
      errors: []
    };

    try {
      // 1. Sync Chart of Accounts & Live Employee Zoho Closing Balances
      try {
        const accounts = await zohoBooksService.syncChartOfAccounts();
        summary.coa_synced = accounts.length;
      } catch (err) {
        summary.errors.push(`Chart of Accounts: ${err.message}`);
      }

      // 2. Sync Active Zoho Projects
      try {
        const projects = await zohoBooksService.syncProjects();
        summary.projects_synced = projects.length;
      } catch (err) {
        summary.errors.push(`Projects: ${err.message}`);
      }

      // 3. Sync Contacts (Customers & Vendors)
      try {
        const contacts = await zohoBooksService.syncContacts();
        summary.contacts_synced = contacts.length;
      } catch (err) {
        summary.errors.push(`Contacts: ${err.message}`);
      }

      await db.updateZohoConfig({ last_sync_at: new Date().toISOString() });
      await db.addSyncLog('reference_sync', summary.errors.length ? 'warning' : 'success', summary);
    } catch (err) {
      summary.errors.push(`General: ${err.message}`);
      await db.addSyncLog('reference_sync', 'failure', summary, err.message);
    } finally {
      this.isSyncingRefData = false;
      summary.completed_at = new Date().toISOString();
    }

    return summary;
  }

  // Backward-compatible alias (strictly reference-data only — never pushes unexported expenses)
  async runFullSync() {
    return this.syncReferenceData();
  }

  // Generate a consistent, human-readable Report ID for an export batch
  generateReportId(expenses = [], explicitReportId = null) {
    if (explicitReportId) return explicitReportId;
    const now = new Date();
    const dateStamp = now.toISOString().substring(0, 10).replace(/-/g, '');
    const timeStamp = now.toISOString().substring(11, 16).replace(':', '');
    const first = expenses[0] || {};
    const empTag = (first.employee_code || first.employee_name || 'BATCH')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 6) || 'BATCH';
    return `REP-${empTag}-${dateStamp}-${timeStamp}`;
  }

  /**
   * Export-Gated Zoho Sync:
   * Syncs the specified expenses to Zoho Books and locks them as exported.
   * - Already-synced expenses (with zoho_journal_id & sync_status === 'synced') are NEVER duplicated.
   * - Recalled & edited expenses (with zoho_journal_id & sync_status !== 'synced') UPDATE Zoho via PUT.
   * - New local drafts (no zoho_journal_id) CREATE in Zoho via POST.
   * - Any expense that fails to sync remains UNEXPORTED (is_exported = false, sync_status = 'failed')
   *   so the user can inspect the exact error, fix it, and retry cleanly.
   */
  async syncExpensesForExport(expenseIds = [], options = {}) {
    if (!Array.isArray(expenseIds) || expenseIds.length === 0) {
      throw new Error('At least one expense ID is required to export and sync.');
    }

    const { user = null, reportId: requestedReportId = null } = options;

    // Resolve target expenses from DB
    const matched = await db.getExpensesByIds(expenseIds);
    if (matched.length === 0) {
      throw new Error('No matching expenses found to export.');
    }

    // Enforce employee access control
    const targetExpenses = matched.filter(exp => {
      if (user && user.role === 'employee') {
        return exp.employee_id === user.id ||
          (user.name && exp.employee_name && user.name.toLowerCase().trim() === exp.employee_name.toLowerCase().trim());
      }
      return true;
    });

    if (targetExpenses.length === 0) {
      throw new Error('You do not have permission to export the selected expenses.');
    }

    // Prevent concurrent double-export on the same expense IDs
    const alreadyInFlight = targetExpenses.filter(e => this.activeExportIds.has(String(e.id)));
    if (alreadyInFlight.length > 0) {
      throw new Error('An export & Zoho sync is already in progress for one or more of these expenses. Please wait.');
    }

    targetExpenses.forEach(e => this.activeExportIds.add(String(e.id)));

    const now = new Date().toISOString();
    const batchReportId = this.generateReportId(targetExpenses, requestedReportId);

    const synced = [];
    const updated = [];
    const alreadySynced = [];
    const failed = [];
    const exportedExpenses = [];
    const affectedEmployeeIds = new Set();

    try {
      for (const exp of targetExpenses) {
        try {
          const employee = await db.getEmployeeById(exp.employee_id);
          if (!employee) {
            throw new Error(`Employee record (${exp.employee_id}) not found.`);
          }

          affectedEmployeeIds.add(employee.id);

          let zohoResult = null;
          let outcome = 'synced';

          if (exp.zoho_journal_id && exp.sync_status === 'synced') {
            // Idempotency: already synced to Zoho Books — do NOT duplicate!
            zohoResult = {
              zoho_journal_id: exp.zoho_journal_id,
              zoho_journal_number: exp.zoho_journal_number || 'N/A'
            };
            outcome = 'already_synced';
          } else if (exp.zoho_journal_id && exp.sync_status !== 'synced') {
            // Recalled & edited locally — update existing Zoho Books entry
            zohoResult = await zohoBooksService.updateExpenseJournal(exp, employee);
            outcome = 'updated';
          } else {
            // Local draft — push to Zoho Books for the first time at export!
            zohoResult = await zohoBooksService.createExpenseJournal(exp, employee);
            outcome = 'synced';
          }

          // Persist synced + exported state immediately per item so partial batches never duplicate on retry
          const saved = await db.saveExpense({
            ...exp,
            paid_through_account_id: employee.petty_cash_account_id || exp.paid_through_account_id,
            paid_through_account_name: employee.petty_cash_account_name || exp.paid_through_account_name,
            zoho_journal_id: zohoResult.zoho_journal_id,
            zoho_journal_number: zohoResult.zoho_journal_number,
            sync_status: 'synced',
            sync_error: null,
            last_synced_at: now,
            added_to_report: true,
            added_to_report_at: exp.added_to_report_at || now,
            is_exported: true,
            exported_at: exp.exported_at || now,
            report_id: exp.report_id || batchReportId,
            recall_status: null
          });

          exportedExpenses.push(saved);

          const itemSummary = {
            id: saved.id,
            description: saved.description,
            amount: saved.amount,
            expense_date: saved.expense_date,
            employee_name: saved.employee_name,
            zoho_journal_id: saved.zoho_journal_id,
            zoho_journal_number: saved.zoho_journal_number
          };

          if (outcome === 'already_synced') alreadySynced.push(itemSummary);
          else if (outcome === 'updated') updated.push(itemSummary);
          else synced.push(itemSummary);

          // Respect Zoho Books rate limits between write calls
          if (outcome !== 'already_synced') {
            await new Promise(r => setTimeout(r, 120));
          }
        } catch (itemErr) {
          console.error(`❌ Export sync failed for expense ${exp.id}:`, itemErr.message);

          // Keep failed expense UNEXPORTED so the user can fix it and retry cleanly
          await db.saveExpense({
            ...exp,
            sync_status: 'failed',
            sync_error: itemErr.message,
            is_exported: false,
            exported_at: null
          });

          failed.push({
            id: exp.id,
            description: exp.description,
            amount: exp.amount,
            expense_date: exp.expense_date,
            employee_name: exp.employee_name,
            error: itemErr.message
          });
        }
      }

      // Refresh official Zoho closing balance once per affected employee
      const employeeBalances = {};
      for (const empId of affectedEmployeeIds) {
        try {
          const emp = await db.getEmployeeById(empId);
          if (emp && emp.petty_cash_account_id) {
            const liveBal = await zohoBooksService.getPettyCashBalance(emp.petty_cash_account_id, true);
            if (typeof liveBal === 'number') {
              await db.updateEmployeeZohoBalance(emp.id, liveBal);
            }
          }
          const refreshedEmp = await db.getEmployeeById(empId);
          if (refreshedEmp) {
            employeeBalances[empId] = {
              zoho_balance: refreshedEmp.zoho_balance,
              pending_export_total: refreshedEmp.pending_export_total,
              available_balance: refreshedEmp.available_balance,
              current_balance: refreshedEmp.current_balance
            };
          }
        } catch (balErr) {
          console.warn(`Notice refreshing Zoho balance for ${empId}:`, balErr.message);
        }
      }

      const logStatus = failed.length === 0 ? 'success' : (exportedExpenses.length > 0 ? 'warning' : 'failure');
      await db.addSyncLog(
        'export_batch_sync',
        logStatus,
        {
          report_id: batchReportId,
          total: targetExpenses.length,
          synced_count: synced.length,
          updated_count: updated.length,
          already_synced_count: alreadySynced.length,
          failed_count: failed.length
        },
        failed.length > 0 ? failed.map(f => `${f.description}: ${f.error}`).join(' | ') : null
      );

      return {
        success: failed.length === 0,
        partial: failed.length > 0 && exportedExpenses.length > 0,
        report_id: batchReportId,
        total: targetExpenses.length,
        synced_count: synced.length,
        updated_count: updated.length,
        already_synced_count: alreadySynced.length,
        exported_count: exportedExpenses.length,
        failed_count: failed.length,
        synced,
        updated,
        already_synced: alreadySynced,
        failed,
        exported_expenses: exportedExpenses,
        employee_balances: employeeBalances
      };
    } finally {
      targetExpenses.forEach(e => this.activeExportIds.delete(String(e.id)));
    }
  }
}

module.exports = new SyncService();
