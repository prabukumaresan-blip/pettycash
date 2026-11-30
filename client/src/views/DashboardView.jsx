import React, { useState, useMemo, useCallback } from 'react';
import {
  Wallet,
  Plus,
  ArrowUpRight,
  ArrowDownLeft,
  Clock,
  CheckCircle2,
  Search,
  Filter,
  RefreshCw,
  FileSpreadsheet,
  CheckSquare,
  Square,
  X,
  Lock,
  RotateCcw,
  Paperclip,
  Printer,
  Download,
  AlertTriangle,
  Edit2,
  Trash2
} from 'lucide-react';
import ExpenseCard from '../components/ExpenseCard';
import { formatOMR, getSettlementStatus } from '../utils/currency';
import { api } from '../utils/api';

export default function DashboardView({
  currentEmployee,
  currentUser,
  employees = [],
  expenses = [],
  onOpenLogModal,
  onEditExpense,
  onDeleteExpense,
  onRetrySync,
  onSyncNow,
  isSyncing,
  onUpdateReportStatus,
  onNavigateToReports,
  onRequestRecall,
  onApproveRecall,
  onRejectRecall,
  onViewReceipt,
  onMarkSelectedExported,
  onRefreshData
}) {
  const effectiveUser = currentUser || currentEmployee;
  const isAdmin = effectiveUser?.role === 'admin';
  const [selectedEmployeeFilter, setSelectedEmployeeFilter] = useState('');
  const [filterTab, setFilterTab] = useState('all'); // 'all', 'marked', 'unmarked', 'synced', 'recalls'
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState(new Set());
  const [isUpdatingReport, setIsUpdatingReport] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const itemsPerPage = 25;

  const targetEmployee = (isAdmin && selectedEmployeeFilter)
    ? employees.find((e) => e.id === selectedEmployeeFilter)
    : currentEmployee;
  const activeAccountOwner = targetEmployee || effectiveUser;

  // Filter expenses for current employee (or specific employee filter for admin, or all if viewing whole company)
  const employeeExpenses = expenses.filter((e) => {
    if (isAdmin && !selectedEmployeeFilter) return true;
    const emp = targetEmployee || currentEmployee;
    if (!emp) return true;
    return (
      e.employee_id === emp.id ||
      (e.employee_name &&
        emp.name &&
        e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim()) ||
      (e.employee_email &&
        emp.email &&
        e.employee_email.toLowerCase().trim() === emp.email.toLowerCase().trim()) ||
      (e.paid_through_account_name &&
        emp.petty_cash_account_name &&
        e.paid_through_account_name.toLowerCase().trim() === emp.petty_cash_account_name.toLowerCase().trim())
    );
  });

  const currentBal = parseFloat(activeAccountOwner?.current_balance || 0);
  const settlement = getSettlementStatus(currentBal, activeAccountOwner?.name || 'Petty Cash');

  const exportedIdSet = useMemo(() => {
    return api.getExportedIds ? api.getExportedIds() : new Set();
  }, [expenses]);

  const isItemExported = useCallback((e) => {
    if (!e) return false;
    if (e.is_exported) return true;
    if (e.id && exportedIdSet.has(String(e.id))) return true;
    if (e.zoho_journal_id && exportedIdSet.has(String(e.zoho_journal_id))) return true;
    return false;
  }, [exportedIdSet]);

  const notExportedExpenses = employeeExpenses.filter((e) => !isItemExported(e));
  const notExportedAmount = notExportedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const unmarkedExpenses = notExportedExpenses.filter((e) => !e.added_to_report);
  const unmarkedAmount = unmarkedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const markedExpenses = notExportedExpenses.filter((e) => e.added_to_report);
  const markedAmount = markedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const exportedExpenses = employeeExpenses.filter((e) => isItemExported(e));
  const exportedAmount = exportedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const syncedExpenses = notExportedExpenses.filter((e) => e.sync_status === 'synced');
  const pendingSyncExpenses = notExportedExpenses.filter((e) => e.sync_status === 'pending' || e.sync_status === 'failed');
  const pendingRecallCount = employeeExpenses.filter((e) => e.recall_status === 'pending').length;

  // Filter list: Never show exported expense logs in Petty Cash Transactions!
  const filteredList = employeeExpenses.filter((e) => {
    // Condition: Exclude exported expense logs from Petty Cash Transactions
    if (isItemExported(e)) return false;

    if (filterTab === 'marked' && !e.added_to_report) return false;
    if (filterTab === 'unmarked' && e.added_to_report) return false;
    if (filterTab === 'synced' && e.sync_status !== 'synced') return false;
    if (filterTab === 'pending_sync' && e.sync_status === 'synced') return false;
    if (filterTab === 'recalls' && e.recall_status !== 'pending') return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchDesc = e.description && e.description.toLowerCase().includes(q);
      const matchCat = e.category_name && e.category_name.toLowerCase().includes(q);
      const matchProj = e.project_name && e.project_name.toLowerCase().includes(q);
      const matchInv = e.invoice_number && e.invoice_number.toLowerCase().includes(q);
      const matchZohoNum = (e.zoho_journal_number && e.zoho_journal_number.toLowerCase().includes(q)) || (e.zoho_journal_id && String(e.zoho_journal_id).includes(q));
      return matchDesc || matchCat || matchProj || matchInv || matchZohoNum;
    }
    return true;
  });

  // Strict chronological sort: latest expense date & creation timestamp always appears at the very top
  const sortedList = [...filteredList].sort((a, b) => {
    const dateA = a.expense_date || (a.created_at ? a.created_at.split('T')[0] : '');
    const dateB = b.expense_date || (b.created_at ? b.created_at.split('T')[0] : '');
    if (dateA !== dateB) {
      return dateB.localeCompare(dateA);
    }
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    if (timeA !== timeB) {
      return timeB - timeA;
    }
    return (b.id || '').localeCompare(a.id || '');
  });

  React.useEffect(() => {
    setCurrentPage(1);
    setSelectedExpenseIds(new Set());
  }, [filterTab, searchQuery, selectedEmployeeFilter]);

  const totalPages = Math.ceil(sortedList.length / itemsPerPage);
  const paginatedList = sortedList.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const handleToggleSelect = (id) => {
    setSelectedExpenseIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0) {
      setSelectedExpenseIds(new Set());
    } else {
      setSelectedExpenseIds(new Set(paginatedList.map((e) => e.id)));
    }
  };

  const handleClearSelection = () => {
    setSelectedExpenseIds(new Set());
  };

  const handleBulkMarkExported = async () => {
    if (selectedExpenseIds.size === 0) return;
    setIsUpdatingReport(true);
    try {
      const targetExpenses = employeeExpenses.filter(e => selectedExpenseIds.has(e.id));
      const allIds = targetExpenses.flatMap(e => [e.id, e.zoho_journal_id].filter(Boolean));
      if (allIds.length === 0) return;

      if (api.addExportedIds) {
        api.addExportedIds(allIds);
      }
      setSelectedExpenseIds(new Set());

      const cleanCode = (activeAccountOwner?.employee_code || activeAccountOwner?.name || 'EMP').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'EMP';
      const batchReportId = `REP-${cleanCode}-${new Date().toISOString().replace(/[-:T]/g, '').slice(2, 12)}`;
      if (onMarkSelectedExported) {
        await onMarkSelectedExported(allIds, batchReportId);
      }
    } finally {
      setIsUpdatingReport(false);
    }
  };

  const handleBulkReportStatus = async (addedToReport) => {
    if (!onUpdateReportStatus || selectedExpenseIds.size === 0) return;
    const ids = Array.from(selectedExpenseIds);
    setSelectedExpenseIds(new Set());
    setIsUpdatingReport(true);
    try {
      await onUpdateReportStatus(ids, addedToReport);
    } finally {
      setIsUpdatingReport(false);
    }
  };

  const handleExportTransactions = async (format) => {
    try {
      if (selectedExpenseIds.size === 0) {
        alert('Please select at least one transaction using the checkboxes to export.');
        return;
      }

      if (format === 'pdf') setIsExportingPdf(true);
      else setIsExportingCsv(true);

      const targetExpenses = employeeExpenses.filter(e => selectedExpenseIds.has(e.id));
      const targetIds = targetExpenses.map(e => e.id);
      const allIds = targetExpenses.flatMap(e => [e.id, e.zoho_journal_id].filter(Boolean));

      // 1. Immediately stamp exported status locally to guarantee zero latency and eliminate race conditions
      if (api.addExportedIds && allIds.length > 0) {
        api.addExportedIds(allIds);
      }
      setSelectedExpenseIds(new Set());

      // 2. Prepare export filters
      const filters = {
        mark_exported: 'true',
        expense_ids: targetIds.join(',')
      };
      if (selectedEmployeeFilter) {
        filters.employee_id = selectedEmployeeFilter;
      } else if (currentEmployee?.id && currentEmployee.role !== 'admin') {
        filters.employee_id = currentEmployee.id;
      }

      // 3. Mark selected as exported in parent state & server
      if (onMarkSelectedExported && allIds.length > 0) {
        await onMarkSelectedExported(allIds);
      }

      // 4. Download file
      if (format === 'pdf') {
        await api.downloadPdfReport(filters, targetExpenses);
      } else {
        await api.downloadCsvReport(filters, targetExpenses);
      }
    } catch (err) {
      console.error('Failed to export transactions:', err);
      alert('Failed to export: ' + err.message);
    } finally {
      setIsExportingPdf(false);
      setIsExportingCsv(false);
    }
  };

  const handlePrintSingleExpense = async (exp) => {
    try {
      setIsExportingPdf(true);
      const isExp = isItemExported(exp);
      const allIds = [exp.id, exp.zoho_journal_id].filter(Boolean);

      if (!isExp) {
        if (api.addExportedIds && allIds.length > 0) {
          api.addExportedIds(allIds);
        }
        if (onMarkSelectedExported && allIds.length > 0) {
          await onMarkSelectedExported(allIds);
        }
      }

      const filters = {
        employee_id: exp.employee_id,
        expense_ids: exp.id,
        is_reprint: isExp ? 'true' : 'false',
        mark_exported: isExp ? 'false' : 'true'
      };
      await api.downloadPdfReport(filters, [exp]);
    } catch (err) {
      console.error('Failed to print expense voucher:', err);
      alert('Failed to print: ' + err.message);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const selectedTotal = employeeExpenses
    .filter((e) => selectedExpenseIds.has(e.id))
    .reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  return (
    <div className="space-y-5">
      {/* 1. Corporate Executive Account Standing Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 sm:p-6 text-white shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Account Details & Balance */}
          <div className="space-y-3 flex-1">
            <div className="flex items-center space-x-2">
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Petty Cash Account • {activeAccountOwner?.name || effectiveUser?.name || 'Bright Flowers'}
              </span>
              {activeAccountOwner?.petty_cash_account_name && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono border border-slate-700">
                  {activeAccountOwner.petty_cash_account_name}
                </span>
              )}
            </div>

            <div className="flex items-baseline space-x-3">
              <span className="text-3xl sm:text-4xl font-bold tracking-tight text-white font-mono">
                {settlement.formattedAmount}
              </span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                OMR
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded border ${
                  settlement.isEmployeeOwing
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800'
                    : settlement.isCompanyOwing
                    ? 'bg-amber-950/80 text-amber-300 border-amber-800'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {settlement.accountingLabel}
              </span>
            </div>

            {/* Explanatory Standing Note */}
            <p className="text-xs text-slate-300 font-normal leading-relaxed max-w-2xl">
              {settlement.explanation}
            </p>
          </div>

          {/* Corporate Action Buttons */}
          <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center shrink-0">
            {currentEmployee?.role === 'admin' && onSyncNow && (
              <button
                onClick={onSyncNow}
                disabled={isSyncing}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-800 text-slate-200 font-semibold text-xs border border-slate-700 flex items-center justify-center space-x-1.5 transition disabled:opacity-50"
                title="Synchronize live balances with Zoho Books"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-400' : 'text-slate-400'}`} />
                <span>{isSyncing ? 'Syncing...' : 'Sync Zoho'}</span>
              </button>
            )}

            {onNavigateToReports && (
              <button
                onClick={onNavigateToReports}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 active:bg-slate-800 text-slate-200 font-semibold text-xs border border-slate-700 flex items-center justify-center space-x-1.5 transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
                <span>Reports</span>
              </button>
            )}

            <button
              onClick={() => onOpenLogModal(targetEmployee)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-semibold text-xs border border-blue-500 shadow-xs flex items-center justify-center space-x-1.5 transition"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Log Expense</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Corporate KPI Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {/* Total Spent */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Active Expenses</span>
            <Wallet className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2 font-mono">
            {formatOMR(notExportedAmount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {notExportedExpenses.length} active transaction{notExportedExpenses.length === 1 ? '' : 's'}
          </div>
        </div>

        {/* Unmarked / Open Float */}
        <div
          onClick={() => setFilterTab('unmarked')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'unmarked' ? 'border-amber-400 ring-1 ring-amber-400/30' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Unmarked</span>
            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2 font-mono">
            {formatOMR(unmarkedAmount)}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5 font-medium">
            {unmarkedExpenses.length} awaiting staging
          </div>
        </div>

        {/* Marked for Export */}
        <div
          onClick={() => setFilterTab('marked')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'marked' ? 'border-blue-400 ring-1 ring-blue-400/30' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Marked For Export</span>
            <CheckCircle2 className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2 font-mono">
            {formatOMR(markedAmount)}
          </div>
          <div className="text-[11px] text-blue-700 mt-0.5 font-medium">
            {markedExpenses.length} staged for statement
          </div>
        </div>

        {/* Zoho Synced */}
        <div
          onClick={() => setFilterTab('synced')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'synced' ? 'border-emerald-400 ring-1 ring-emerald-400/30' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Zoho Synced</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2 font-mono">
            {syncedExpenses.length}{' '}
            <span className="text-xs font-normal text-slate-400">/ {notExportedExpenses.length}</span>
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5 font-medium flex items-center space-x-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            <span>
              {pendingSyncExpenses.length === 0
                ? 'All active posted to Zoho Books'
                : `${pendingSyncExpenses.length} pending sync`}
            </span>
          </div>
        </div>

        {/* Account Standing */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Account Standing</span>
            {settlement.isEmployeeOwing ? (
              <ArrowUpRight className="w-4 h-4 text-emerald-600 stroke-[2.5]" />
            ) : settlement.isCompanyOwing ? (
              <ArrowDownLeft className="w-4 h-4 text-amber-600 stroke-[2.5]" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-slate-400" />
            )}
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2 font-mono">
            {settlement.formattedAmount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-medium truncate">
            {settlement.accountingLabel}
          </div>
        </div>
      </div>

      {/* Admin Call Back Review Banner */}
      {effectiveUser.role === 'admin' && pendingRecallCount > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center font-bold shrink-0 border border-amber-200">
              <RotateCcw className="w-4 h-4 text-amber-700" />
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                Exported Report Unlock Requests ({pendingRecallCount})
              </span>
              <p className="text-xs font-medium text-slate-700">
                Staff member has requested to unlock {pendingRecallCount} exported expense voucher(s) for correction.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFilterTab('recalls')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-white font-semibold text-xs shadow-xs transition"
          >
            Review Requests ({pendingRecallCount})
          </button>
        </div>
      )}

      {/* 3. Transaction Ledger Controls & Filter Tabs */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Petty Cash Transactions</h2>
            <p className="text-xs text-slate-500">Active petty cash transactions • Exported statements are archived in Reports</p>
          </div>

          {/* Right Header Controls: Employee Filter (Admin), Search & Direct Export Options */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {/* Admin Employee Switcher */}
            {isAdmin && employees && employees.length > 0 && (
              <div className="relative w-full sm:w-56 shrink-0">
                <select
                  value={selectedEmployeeFilter}
                  onChange={(e) => setSelectedEmployeeFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400"
                >
                  <option value="">All Staff Accounts ({expenses.length})</option>
                  {employees.map((emp) => {
                    const count = expenses.filter(
                      (e) =>
                        e.employee_id === emp.id ||
                        (e.employee_name &&
                          emp.name &&
                          e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim())
                    ).length;
                    return (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({count})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Search Input */}
            <div className="relative w-full sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, invoice..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 focus:border-slate-400"
              />
            </div>

            {/* Direct Export Buttons for Petty Cash Transactions (Condition 1: Checkbox selection required) */}
            <div className="flex items-center space-x-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleExportTransactions('pdf')}
                disabled={selectedExpenseIds.size === 0 || isExportingPdf || isExportingCsv}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition ${
                  selectedExpenseIds.size > 0
                    ? 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 shadow-2xs cursor-pointer'
                    : 'bg-slate-50 text-slate-400 border border-slate-200/60 cursor-not-allowed opacity-60'
                }`}
                title={selectedExpenseIds.size > 0 ? `Export ${selectedExpenseIds.size} selected transaction(s) to PDF` : 'Select transactions using checkboxes to export PDF'}
              >
                {isExportingPdf ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-600" />
                ) : (
                  <Printer className="w-3.5 h-3.5 text-slate-600" />
                )}
                <span>{selectedExpenseIds.size > 0 ? `PDF (${selectedExpenseIds.size})` : 'Export PDF'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportTransactions('csv')}
                disabled={selectedExpenseIds.size === 0 || isExportingPdf || isExportingCsv}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition ${
                  selectedExpenseIds.size > 0
                    ? 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 shadow-2xs cursor-pointer'
                    : 'bg-slate-50 text-slate-400 border border-slate-200/60 cursor-not-allowed opacity-60'
                }`}
                title={selectedExpenseIds.size > 0 ? `Export ${selectedExpenseIds.size} selected transaction(s) to CSV` : 'Select transactions using checkboxes to export CSV'}
              >
                {isExportingCsv ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-600" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                )}
                <span>{selectedExpenseIds.size > 0 ? `CSV (${selectedExpenseIds.size})` : 'Export CSV'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Corporate Segmented Filter Tabs */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 bg-slate-100 p-1 rounded-lg border border-slate-200/80 text-xs">
          <button
            onClick={() => setFilterTab('all')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 ${
              filterTab === 'all'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            All Active ({notExportedExpenses.length})
          </button>

          <button
            onClick={() => setFilterTab('marked')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 ${
              filterTab === 'marked'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
            <span>Marked for Export ({markedExpenses.length})</span>
          </button>

          <button
            onClick={() => setFilterTab('unmarked')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 ${
              filterTab === 'unmarked'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            <span>Unmarked ({unmarkedExpenses.length})</span>
          </button>

          <button
            onClick={() => setFilterTab('synced')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 ${
              filterTab === 'synced'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Zoho Synced ({syncedExpenses.length})</span>
          </button>

          {pendingRecallCount > 0 && (
            <button
              onClick={() => setFilterTab('recalls')}
              className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 ${
                filterTab === 'recalls'
                  ? 'bg-white text-slate-900 shadow-2xs font-bold'
                  : 'text-amber-800 hover:bg-white/60'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-700" />
              <span>Review Requests ({pendingRecallCount})</span>
            </button>
          )}

          {exportedExpenses.length > 0 && onNavigateToReports && (
            <button
              type="button"
              onClick={onNavigateToReports}
              className="px-3 py-1.5 rounded-md font-semibold text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition shrink-0 flex items-center space-x-1.5 cursor-pointer ml-auto"
              title="View archived statement packages in Reports"
            >
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              <span>Exported Statements ({exportedExpenses.length}) &rarr;</span>
            </button>
          )}
        </div>
      </div>

      {/* 4. Bulk Action Bar for Selected Rows */}
      {selectedExpenseIds.size > 0 && (
        <div className="p-3 sm:p-4 rounded-xl bg-slate-900 text-white shadow-lg border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center space-x-3">
            <div className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center font-bold shrink-0">
              <CheckSquare className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-white block">
                  {selectedExpenseIds.size} expense{selectedExpenseIds.size > 1 ? 's' : ''} selected
                </span>
                {filteredList.length > paginatedList.length && selectedExpenseIds.size === paginatedList.length && (
                  <button
                    type="button"
                    onClick={() => setSelectedExpenseIds(new Set(filteredList.map((e) => e.id)))}
                    className="text-[11px] text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
                  >
                    (Select all {filteredList.length})
                  </button>
                )}
              </div>
              <span className="text-[11px] text-slate-300 font-mono">
                Total: {formatOMR(selectedTotal)}
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            {/* Mark for Export (Condition 2) */}
            <button
              onClick={() => handleBulkReportStatus(true)}
              disabled={isUpdatingReport}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs flex items-center space-x-1.5 transition disabled:opacity-50 shadow-xs cursor-pointer"
              title="Mark selected expenses to display in Export section"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Mark for Export</span>
            </button>

            <button
              onClick={() => handleBulkReportStatus(false)}
              disabled={isUpdatingReport}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 flex items-center space-x-1 transition disabled:opacity-50 cursor-pointer"
              title="Remove from Export staging"
            >
              <X className="w-3.5 h-3.5 text-slate-400" />
              <span>Unmark</span>
            </button>

            {/* Direct Export Selected Options */}
            <button
              onClick={() => handleExportTransactions('pdf')}
              disabled={isExportingPdf || isExportingCsv}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-semibold text-xs flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
              title="Download PDF statement of selected items and mark as exported"
            >
              <Printer className="w-3.5 h-3.5 text-slate-700" />
              <span>Export PDF</span>
            </button>

            <button
              onClick={() => handleExportTransactions('csv')}
              disabled={isExportingPdf || isExportingCsv}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-semibold text-xs flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
              title="Download CSV spreadsheet of selected items"
            >
              <Download className="w-3.5 h-3.5 text-slate-700" />
              <span>Export CSV</span>
            </button>

            {/* Mark Selected as Exported */}
            <button
              onClick={handleBulkMarkExported}
              disabled={isUpdatingReport}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
              title="Directly mark selected expenses as exported without download"
            >
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              <span>Mark as Exported</span>
            </button>

            {onNavigateToReports && (
              <button
                onClick={onNavigateToReports}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 flex items-center space-x-1 transition cursor-pointer"
                title="View in Export / Reports section"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                <span>Go to Export Section</span>
              </button>
            )}

            <button
              onClick={handleClearSelection}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
              title="Clear selection"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Select All Visible Control */}
      {paginatedList.length > 0 && (
        <div className="flex items-center justify-between text-xs px-1 text-slate-500 font-medium">
          <button
            onClick={handleSelectAllVisible}
            className="flex items-center space-x-1.5 hover:text-slate-900 font-semibold transition cursor-pointer"
          >
            {selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0 ? (
              <>
                <CheckSquare className="w-4 h-4 text-slate-900" />
                <span>Deselect All on Page</span>
              </>
            ) : (
              <>
                <Square className="w-4 h-4 text-slate-400" />
                <span>Select All on Page ({paginatedList.length})</span>
              </>
            )}
          </button>
          {selectedExpenseIds.size > 0 && (
            <span className="text-slate-700 font-semibold">
              {selectedExpenseIds.size} of {paginatedList.length} selected
            </span>
          )}
        </div>
      )}

      {/* 5. Corporate Expense Ledger View */}
      {filteredList.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-3">
            <Wallet className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">No active transactions found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {filterTab === 'marked'
              ? 'No active expenses are currently marked for export.'
              : filterTab === 'unmarked'
              ? 'No unmarked active expenses found.'
              : searchQuery.trim()
              ? 'No active transactions match your search query.'
              : 'All recorded expenses have been exported to official statements or none logged yet.'}
          </p>
          <div className="flex items-center justify-center space-x-2 mt-4">
            <button
              onClick={onOpenLogModal}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
            >
              + Log First Expense
            </button>
            {exportedExpenses.length > 0 && onNavigateToReports && (
              <button
                onClick={onNavigateToReports}
                className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition flex items-center space-x-1.5"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>View {exportedExpenses.length} Exported Statements</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Corporate Data Table (visible sm and up) */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-3.5 w-10">
                    <input
                      type="checkbox"
                      checked={selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0}
                      onChange={handleSelectAllVisible}
                      className="w-4 h-4 rounded text-slate-900 border-slate-300 focus:ring-slate-400 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-3 w-24">Date</th>
                  <th className="py-3 px-3 w-28">Ref / Inv #</th>
                  <th className="py-3 px-3">Description & Category</th>
                  <th className="py-3 px-3 w-40">Project</th>
                  <th className="py-3 px-3 w-28 text-right">Amount</th>
                  <th className="py-3 px-3 w-32 text-center">Zoho Sync</th>
                  <th className="py-3 px-3 w-32 text-center">Export Status</th>
                  <th className="py-3 px-3 w-20 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-normal">
                {paginatedList.map((exp) => {
                  const isExpSelected = selectedExpenseIds.has(exp.id);
                  const hasReceipt = Boolean(exp.receipt_url || exp.receipt_file_name);
                  const receiptUrl =
                    exp.receipt_url ||
                    (exp.receipt_file_name ? `/uploads/${exp.receipt_file_name}` : null);
                  const receiptName = exp.receipt_file_name || 'Receipt Document';

                  return (
                    <tr
                      key={exp.id}
                      className={`hover:bg-slate-50/80 transition ${
                        isExpSelected ? 'bg-slate-50/60' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3 px-3.5">
                        <input
                          type="checkbox"
                          checked={isExpSelected}
                          onChange={() => handleToggleSelect(exp.id)}
                          className="w-4 h-4 rounded text-slate-900 border-slate-300 focus:ring-slate-400 cursor-pointer"
                        />
                      </td>

                      {/* Date */}
                      <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                        {exp.expense_date}
                      </td>

                      {/* Invoice / Reference */}
                      <td className="py-3 px-3">
                        {exp.invoice_number ? (
                          <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            {exp.invoice_number}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </td>

                      {/* Description & Category */}
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 leading-snug line-clamp-1">
                          {exp.description}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center space-x-1.5">
                          <span>{exp.category_name || 'Petty Cash Purchases'}</span>
                          {hasReceipt && (
                            <button
                              type="button"
                              onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                              className="text-slate-500 hover:text-slate-800 inline-flex items-center space-x-0.5"
                              title="View receipt attachment"
                            >
                              <Paperclip className="w-3 h-3 text-slate-400" />
                              <span className="underline text-[10px]">Doc</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Project */}
                      <td className="py-3 px-3 text-slate-600 text-xs">
                        <span className="line-clamp-1" title={exp.project_name || 'Company Operations'}>
                          {exp.project_name || 'General Operations'}
                        </span>
                      </td>

                      {/* Amount */}
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatOMR(exp.amount)}
                      </td>

                      {/* Zoho Sync Status */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {exp.sync_status === 'synced' ? (
                          <span
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-2xs"
                            title={`Zoho Books Synced${exp.zoho_journal_number && exp.zoho_journal_number !== 'N/A' ? ` • Voucher #${exp.zoho_journal_number}` : (exp.zoho_journal_id ? ` • ID: ${exp.zoho_journal_id}` : '')}${exp.last_synced_at ? ` • ${new Date(exp.last_synced_at).toLocaleString()}` : ''}`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{exp.zoho_journal_number && exp.zoho_journal_number !== 'N/A' ? `#${exp.zoho_journal_number}` : 'Zoho Synced'}</span>
                          </span>
                        ) : exp.sync_status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => onRetrySync && onRetrySync(exp.id)}
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition cursor-pointer"
                            title="Pending Zoho Sync • Click to sync now"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-600 animate-pulse shrink-0" />
                            <span>Pending Sync</span>
                          </button>
                        ) : exp.sync_status === 'failed' ? (
                          <button
                            type="button"
                            onClick={() => onRetrySync && onRetrySync(exp.id)}
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 transition cursor-pointer"
                            title={`Sync Failed: ${exp.sync_error || 'Unknown error'} • Click to retry`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span>Sync Failed</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            <span>Not Synced</span>
                          </span>
                        )}
                      </td>

                      {/* Status: Exported / Marked for Export / Not Exported (Display Only - selection done via checkboxes) */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {isItemExported(exp) ? (
                          <span
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-2xs"
                            title="Exported in official statement"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Exported</span>
                          </span>
                        ) : exp.added_to_report ? (
                          <span
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs"
                            title="Marked for Export"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span>Marked for Export</span>
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 shadow-2xs"
                            title="Not Exported"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                            <span>Not Exported</span>
                          </span>
                        )}
                      </td>

                      {/* Row Actions */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end space-x-1">
                          {onEditExpense && !isItemExported(exp) && (
                            <button
                              onClick={() => onEditExpense(exp)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                              title="Edit Expense"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onDeleteExpense && (
                            isItemExported(exp) ? (
                              <span
                                className="p-1 text-slate-300 cursor-not-allowed inline-flex items-center"
                                title="Exported: Locked in official report. Can only be deleted directly in Zoho Books."
                              >
                                <Lock className="w-3.5 h-3.5 text-slate-400" />
                              </span>
                            ) : (
                              <button
                                onClick={() => onDeleteExpense(exp)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                title="Delete Expense"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (visible under md) */}
          <div className="md:hidden space-y-2.5">
            {paginatedList.map((exp) => (
              <ExpenseCard
                key={exp.id}
                expense={exp}
                onEdit={onEditExpense}
                onDelete={onDeleteExpense}
                onRetrySync={onRetrySync}
                onPrint={handlePrintSingleExpense}
                isSelected={selectedExpenseIds.has(exp.id)}
                onToggleSelect={handleToggleSelect}
                onRequestRecall={onRequestRecall}
                onApproveRecall={onApproveRecall}
                onRejectRecall={onRejectRecall}
                onViewReceipt={onViewReceipt}
                currentUser={currentUser}
              />
            ))}
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 px-1 text-xs text-slate-500 font-medium">
              <span>
                Showing {(currentPage - 1) * itemsPerPage + 1} to{' '}
                {Math.min(currentPage * itemsPerPage, filteredList.length)} of {filteredList.length}{' '}
                transactions
              </span>
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition"
                >
                  Previous
                </button>
                <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-800 font-bold">
                  {currentPage} / {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
