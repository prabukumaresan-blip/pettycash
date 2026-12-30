const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');
const zohoBooksService = require('./zohoBooksService');

/**
 * SyncService — Multi-Company Export-Gated Zoho Books Synchronization
 * Every operation is strictly scoped by companyId so different companies
 * sync independently with their own Zoho Books accounts/organizations.
 */
class SyncService {
  constructor() {
    this.syncingRefDataCompanies = new Set();
    this.activeExportIds = new Set();
  }

  init() {
    console.log('✅ Multi-Company Export-Gated Zoho Books Sync active');
  }

  // Refresh read-only Zoho Books reference data for ONE company (never pushes draft expenses!)
  async syncReferenceData(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    if (this.syncingRefDataCompanies.has(cid)) {
      return { in_progress: true, company_id: cid, message: 'Reference data sync already in progress for this company' };
    }

    this.syncingRefDataCompanies.add(cid);
    const summary = {
      company_id: cid,
      started_at: new Date().toISOString(),
      mode: 'export_gated_reference_only',
      coa_synced: 0,
      projects_synced: 0,
      contacts_synced: 0,
      errors: []
    };

    try {
      try {
        const accounts = await zohoBooksService.syncChartOfAccounts(cid);
        summary.coa_synced = accounts.length;
      } catch (err) {
        summary.errors.push(`Chart of Accounts: ${err.message}`);
      }

      try {
        const projects = await zohoBooksService.syncProjects(cid);
        summary.projects_synced = projects.length;
      } catch (err) {
        summary.errors.push(`Projects: ${err.message}`);
      }

      try {
        const contacts = await zohoBooksService.syncContacts(cid);
        summary.contacts_synced = contacts.length;
      } catch (err) {
        summary.errors.push(`Contacts: ${err.message}`);
      }

      await db.updateZohoConfig({ last_sync_at: new Date().toISOString() }, cid);
      await db.addSyncLog('reference_sync', summary.errors.length ? 'warning' : 'success', summary, null, cid);
    } catch (err) {
      summary.errors.push(`General: ${err.message}`);
      await db.addSyncLog('reference_sync', 'failure', summary, err.message, cid);
    } finally {
      this.syncingRefDataCompanies.delete(cid);
      summary.completed_at = new Date().toISOString();
    }

    return summary;
  }

  async runFullSync(companyId = DEFAULT_COMPANY_ID) {
    return this.syncReferenceData(companyId);
  }

  generateReportId(company, expenses = [], explicitReportId = null) {
    if (explicitReportId) return explicitReportId;
    const now = new Date();
    const dateStamp = now.toISOString().substring(0, 10).replace(/-/g, '');
    const timeStamp = now.toISOString().substring(11, 16).replace(':', '');
    const compTag = (company?.code || 'REP').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5) || 'REP';
    const uniqueEmps = [...new Set(expenses.map(e => e.employee_name).filter(Boolean))];
    const empTag = uniqueEmps.length === 1
      ? uniqueEmps[0].replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'STAFF'
      : 'BATCH';
    return `REP-${compTag}-${empTag}-${dateStamp}-${timeStamp}`;
  }

  // Export-Gated Zoho Sync strictly scoped to companyId
  async syncExpensesForExport(companyId, expenseIds = [], options = {}) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    if (!Array.isArray(expenseIds) || expenseIds.length === 0) {
      throw new Error('At least one expense ID is required to export and sync.');
    }

    const { user = null, reportId: requestedReportId = null } = options;
    const company = await db.getCompanyById(cid);
    if (!company) {
      throw new Error(`Company ${cid} not found.`);
    }

    const matched = await db.getExpensesByIds(expenseIds, cid);
    if (matched.length === 0) {
      throw new Error('No matching expenses found in this company to export.');
    }

    const targetExpenses = matched.filter(exp => {
      if (user && !user.is_super_admin && user.role === 'employee') {
        return exp.employee_id === user.id ||
          (user.name && exp.employee_name && user.name.toLowerCase().trim() === exp.employee_name.toLowerCase().trim());
      }
      return true;
    });

    if (targetExpenses.length === 0) {
      throw new Error('You do not have permission to export the selected expenses.');
    }

    const alreadyInFlight = targetExpenses.filter(e => this.activeExportIds.has(String(e.id)));
    if (alreadyInFlight.length > 0) {
      throw new Error('An export & Zoho sync is already in progress for one or more of these expenses. Please wait.');
    }

    targetExpenses.forEach(e => this.activeExportIds.add(String(e.id)));

    const now = new Date().toISOString();
    const batchReportId = this.generateReportId(company, targetExpenses, requestedReportId);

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
            zohoResult = {
              zoho_journal_id: exp.zoho_journal_id,
              zoho_journal_number: exp.zoho_journal_number || 'N/A'
            };
            outcome = 'already_synced';
          } else if (exp.zoho_journal_id && exp.sync_status !== 'synced') {
            zohoResult = await zohoBooksService.updateExpenseJournal(cid, exp, employee);
            outcome = 'updated';
          } else {
            zohoResult = await zohoBooksService.createExpenseJournal(cid, exp, employee);
            outcome = 'synced';
          }

          const saved = await db.saveExpense({
            ...exp,
            company_id: cid,
            paid_through_account_id: employee.petty_cash_account_id || exp.paid_through_account_id,
            paid_through_account_name: employee.petty_cash_account_name || exp.paid_through_account_name,
            zoho_journal_id: zohoResult.zoho_journal_id,
            zoho_journal_number: zohoResult.zoho_journal_number,
            sync_status: 'synced',
            sync_error: null,
            last_synced_at: now,
            added_to_report: true,
            added_to_report_at: now,
            is_exported: true,
            exported_at: now,
            report_id: batchReportId,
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

          if (outcome !== 'already_synced') {
            await new Promise(r => setTimeout(r, 120));
          }
        } catch (itemErr) {
          console.error(`❌ Export sync failed for ${cid}/${exp.id}:`, itemErr.message);
          await db.saveExpense({
            ...exp,
            company_id: cid,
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

      // Allow Zoho Books ledger a brief moment to settle newly posted expenses before fetching closing balances
      if (synced.length > 0 || updated.length > 0) {
        await new Promise(r => setTimeout(r, 450));
      }

      // Refresh live Zoho balance once per affected employee in this company
      const employeeBalances = {};
      for (const empId of affectedEmployeeIds) {
        try {
          const emp = await db.getEmployeeById(empId);
          if (emp && emp.petty_cash_account_id) {
            const liveBal = await zohoBooksService.getPettyCashBalance(cid, emp.petty_cash_account_id, true);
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
          console.warn(`Post-export Zoho balance refresh notice (${empId}):`, balErr.message);
        }
      }

      const logStatus = failed.length === 0 ? 'success' : (exportedExpenses.length > 0 ? 'warning' : 'failure');
      await db.addSyncLog(
        'export_batch_sync',
        logStatus,
        {
          company_id: cid,
          report_id: batchReportId,
          total: targetExpenses.length,
          synced_count: synced.length,
          updated_count: updated.length,
          already_synced_count: alreadySynced.length,
          failed_count: failed.length
        },
        failed.length > 0 ? failed.map(f => `${f.description}: ${f.error}`).join(' | ') : null,
        cid
      );

      return {
        success: failed.length === 0,
        partial: failed.length > 0 && exportedExpenses.length > 0,
        company_id: cid,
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
