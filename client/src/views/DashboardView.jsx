import React, { useState, useMemo, useEffect } from 'react';
import {
  Wallet,
  Plus,
  CheckCircle2,
  Search,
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
  Trash2,
  CloudOff,
  UploadCloud,
  ArrowRight
} from 'lucide-react';
import ExpenseCard from '../components/ExpenseCard';
import { formatOMR, getSettlementStatus } from '../utils/currency';

export default function DashboardView({
  currentEmployee,
  currentUser,
  employees = [],
  expenses = [],
  zohoStatus = null,
  onOpenLogModal,
  onEditExpense,
  onDeleteExpense,
  onOpenExportModal,
  onSyncNow,
  isSyncing,
  onUpdateReportStatus,
  onNavigateToReports,
  onApproveRecall,
  onRejectRecall,
  onViewReceipt
}) {
  const effectiveUser = currentUser || currentEmployee;
  const isAdmin = effectiveUser?.role === 'admin';

  const [selectedEmployeeFilter, setSelectedEmployeeFilter] = useState('');
  const [filterTab, setFilterTab] = useState('all'); // 'all', 'drafts', 'staged', 'failed', 'recalls'
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState(new Set());
  const [isUpdatingStage, setIsUpdatingStage] = useState(false);
  const itemsPerPage = 25;

  const targetEmployee = (isAdmin && selectedEmployeeFilter)
    ? employees.find((e) => e.id === selectedEmployeeFilter)
    : currentEmployee;
  const activeAccountOwner = targetEmployee || effectiveUser;

  // Scope expenses to selected staff member (or all staff if Admin with "All Staff" selected)
  const scopedExpenses = useMemo(() => {
    return (expenses || []).filter((e) => {
      if (isAdmin && !selectedEmployeeFilter) return true;
      const emp = targetEmployee || currentEmployee;
      if (!emp) return true;
      return (
        e.employee_id === emp.id ||
        (e.employee_name && emp.name && e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim())
      );
    });
  }, [expenses, isAdmin, selectedEmployeeFilter, targetEmployee, currentEmployee]);

  // Categorized buckets
  const activeExpenses = useMemo(() => scopedExpenses.filter((e) => !e.is_exported), [scopedExpenses]);
  const exportedExpenses = useMemo(() => scopedExpenses.filter((e) => Boolean(e.is_exported)), [scopedExpenses]);
  const draftExpenses = useMemo(() => activeExpenses.filter((e) => !e.added_to_report), [activeExpenses]);
  const stagedExpenses = useMemo(() => activeExpenses.filter((e) => Boolean(e.added_to_report)), [activeExpenses]);
  const failedExpenses = useMemo(() => activeExpenses.filter((e) => e.sync_status === 'failed'), [activeExpenses]);
  const pendingRecalls = useMemo(() => scopedExpenses.filter((e) => e.recall_status === 'pending'), [scopedExpenses]);

  const activeTotal = activeExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const draftTotal = draftExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const stagedTotal = stagedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const unsyncedLocalExpenses = activeExpenses.filter((e) => !e.zoho_journal_id && e.sync_status !== 'synced');
  const unsyncedLocalTotal = unsyncedLocalExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  // Balance figures for the active account owner
  const availableBal = parseFloat(activeAccountOwner?.available_balance ?? activeAccountOwner?.current_balance ?? 0);
  const zohoBal = parseFloat(activeAccountOwner?.zoho_balance ?? availableBal);
  const ownerPendingExportTotal = parseFloat(activeAccountOwner?.pending_export_total ?? 0);
  const settlement = getSettlementStatus(availableBal, activeAccountOwner?.name || 'Petty Cash');

  // Filter table list (active unexported expenses, or recall requests tab for admin)
  const filteredList = useMemo(() => {
    const base = filterTab === 'recalls' ? pendingRecalls : activeExpenses;
    return base.filter((e) => {
      if (filterTab === 'drafts' && e.added_to_report) return false;
      if (filterTab === 'staged' && !e.added_to_report) return false;
      if (filterTab === 'failed' && e.sync_status !== 'failed') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (e.description && e.description.toLowerCase().includes(q)) ||
          (e.category_name && e.category_name.toLowerCase().includes(q)) ||
          (e.project_name && e.project_name.toLowerCase().includes(q)) ||
          (e.invoice_number && e.invoice_number.toLowerCase().includes(q)) ||
          (e.employee_name && e.employee_name.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [activeExpenses, pendingRecalls, filterTab, searchQuery]);

  const sortedList = useMemo(() => {
    return [...filteredList].sort((a, b) => {
      const dateA = a.expense_date || '';
      const dateB = b.expense_date || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }, [filteredList]);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedExpenseIds(new Set());
  }, [filterTab, searchQuery, selectedEmployeeFilter]);

  const totalPages = Math.ceil(sortedList.length / itemsPerPage);
  const paginatedList = sortedList.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const selectedExpensesList = useMemo(
    () => activeExpenses.filter((e) => selectedExpenseIds.has(e.id)),
    [activeExpenses, selectedExpenseIds]
  );
  const selectedTotal = selectedExpensesList.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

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

  const handleBulkStage = async (stageFlag) => {
    if (!onUpdateReportStatus || selectedExpenseIds.size === 0) return;
    const ids = Array.from(selectedExpenseIds);
    setIsUpdatingStage(true);
    try {
      await onUpdateReportStatus(ids, stageFlag);
      setSelectedExpenseIds(new Set());
    } finally {
      setIsUpdatingStage(false);
    }
  };

  const handleOpenSelectedExport = (format) => {
    if (selectedExpensesList.length === 0) return;
    onOpenExportModal(selectedExpensesList, format);
    setSelectedExpenseIds(new Set());
  };

  return (
    <div className="space-y-5">
      {/* 1. Executive Account Standing Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 text-white shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-3 flex-1">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Available Balance • {activeAccountOwner?.name || effectiveUser?.name}
              </span>
              {activeAccountOwner?.petty_cash_account_name && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono border border-slate-700">
                  {activeAccountOwner.petty_cash_account_name}
                </span>
              )}
              {zohoStatus?.config?.mock_mode && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-semibold border border-amber-400/30">
                  Sandbox Mode
                </span>
              )}
            </div>

            <div className="flex items-baseline space-x-3 flex-wrap gap-y-1">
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

            {/* Transparent Zoho Ledger vs Local Drafts Breakdown */}
            <div className="flex items-center flex-wrap gap-2 pt-1 text-[11px]">
              <div className="px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/80 text-slate-200 flex items-center space-x-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span className="text-slate-400">Zoho Books Ledger:</span>
                <span className="font-mono font-bold text-white">{formatOMR(zohoBal, true, true)}</span>
              </div>

              <div className="px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/80 text-slate-200 flex items-center space-x-1.5">
                <CloudOff className="w-3 h-3 text-amber-400" />
                <span className="text-slate-400">Local Unsynced Drafts:</span>
                <span className="font-mono font-bold text-amber-300">
                  {ownerPendingExportTotal > 0 ? `-${formatOMR(ownerPendingExportTotal)}` : formatOMR(0)}
                </span>
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center shrink-0">
            {isAdmin && onSyncNow && (
              <button
                onClick={onSyncNow}
                disabled={isSyncing}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
                title="Refresh Zoho Books Accounts, Projects & live balances (never pushes draft expenses)"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-blue-400' : 'text-slate-400'}`} />
                <span>{isSyncing ? 'Refreshing...' : 'Refresh Zoho Ref'}</span>
              </button>
            )}

            {onNavigateToReports && (
              <button
                onClick={onNavigateToReports}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 flex items-center space-x-1.5 transition cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
                <span>Export Center</span>
              </button>
            )}

            <button
              onClick={() => onOpenLogModal(targetEmployee)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs border border-blue-500 shadow-xs flex items-center space-x-1.5 transition cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Log Expense</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Export-Gated Workflow Pipeline Strip */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center flex-wrap gap-2 text-slate-600">
          <span className="inline-flex items-center space-x-1.5 font-semibold text-slate-900">
            <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-bold flex items-center justify-center">1</span>
            <span>Log Locally</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
          <span className="inline-flex items-center space-x-1.5 font-semibold text-slate-900">
            <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">2</span>
            <span>Review & Stage</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
          <span className="inline-flex items-center space-x-1.5 font-semibold text-emerald-800">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">3</span>
            <span>Export & Sync to Zoho Books</span>
          </span>
        </div>
        <span className="text-[11px] text-slate-500 flex items-center space-x-1">
          <CloudOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span>Drafts stay local & never touch Zoho Books until exported.</span>
        </span>
      </div>

      {/* 3. KPI Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div
          onClick={() => setFilterTab('all')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'all' ? 'border-slate-900 ring-1 ring-slate-900/15' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>All Unexported</span>
            <Wallet className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5 font-mono">
            {formatOMR(activeTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {activeExpenses.length} active ({unsyncedLocalExpenses.length} local only)
          </div>
        </div>

        <div
          onClick={() => setFilterTab('drafts')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'drafts' ? 'border-amber-500 ring-1 ring-amber-500/25' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Local Drafts</span>
            <CloudOff className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5 font-mono">
            {formatOMR(draftTotal)}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5 font-medium">
            {draftExpenses.length} editable draft{draftExpenses.length === 1 ? '' : 's'}
          </div>
        </div>

        <div
          onClick={() => setFilterTab('staged')}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            filterTab === 'staged' ? 'border-blue-500 ring-1 ring-blue-500/25' : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold uppercase tracking-wider">
            <span>Staged for Export</span>
            <UploadCloud className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1.5 font-mono">
            {formatOMR(stagedTotal)}
          </div>
          <div className="text-[11px] text-blue-700 mt-0.5 font-medium">
            {stagedExpenses.length} ready to sync & export
          </div>
        </div>

        <div
          onClick={() => (failedExpenses.length > 0 ? setFilterTab('failed') : onNavigateToReports && onNavigateToReports())}
          className={`bg-white p-4 rounded-xl border transition cursor-pointer shadow-2xs ${
            failedExpenses.length > 0
              ? 'border-rose-300 bg-rose-50/40'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider">
            <span className={failedExpenses.length > 0 ? 'text-rose-700' : 'text-slate-500'}>
              {failedExpenses.length > 0 ? 'Sync Errors' : 'Exported Archive'}
            </span>
            {failedExpenses.length > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            ) : (
              <Lock className="w-4 h-4 text-emerald-600" />
            )}
          </div>
          <div className={`text-xl font-bold mt-1.5 font-mono ${failedExpenses.length > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
            {failedExpenses.length > 0 ? failedExpenses.length : exportedExpenses.length}
          </div>
          <div className={`text-[11px] mt-0.5 font-medium ${failedExpenses.length > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
            {failedExpenses.length > 0
              ? 'Needs fix & retry export'
              : 'Synced to Zoho & archived →'}
          </div>
        </div>
      </div>

      {/* Admin Recall Review Banner */}
      {isAdmin && pendingRecalls.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 border border-amber-200">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-800 block">
                Pending Recall Requests ({pendingRecalls.length})
              </span>
              <p className="text-xs text-slate-700">
                Staff requested to unlock {pendingRecalls.length} exported voucher(s) for correction.
              </p>
            </div>
          </div>
          <button
            onClick={() => setFilterTab('recalls')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-white font-semibold text-xs transition cursor-pointer"
          >
            Review Requests ({pendingRecalls.length})
          </button>
        </div>
      )}

      {/* 4. Active Ledger Header & Controls */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              {filterTab === 'recalls' ? 'Exported Recall Requests' : 'Active Petty Cash Workspace'}
            </h2>
            <p className="text-xs text-slate-500">
              Select expenses below to stage or immediately export & sync to Zoho Books
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {isAdmin && employees.length > 0 && (
              <select
                value={selectedEmployeeFilter}
                onChange={(e) => setSelectedEmployeeFilter(e.target.value)}
                className="w-full sm:w-52 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="">All Staff ({expenses.filter(e => !e.is_exported).length} active)</option>
                {employees.map((emp) => {
                  const activeCount = expenses.filter(
                    (e) =>
                      !e.is_exported &&
                      (e.employee_id === emp.id ||
                        (e.employee_name && emp.name && e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim()))
                  ).length;
                  return (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({activeCount} active)
                    </option>
                  );
                })}
              </select>
            )}

            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, ref..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center space-x-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenSelectedExport('pdf')}
                disabled={selectedExpenseIds.size === 0}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition ${
                  selectedExpenseIds.size > 0
                    ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{selectedExpenseIds.size > 0 ? `Export & Sync (${selectedExpenseIds.size})` : 'Export & Sync'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Filter Segmented Bar */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 bg-slate-100 p-1 rounded-lg border border-slate-200/80 text-xs">
          <button
            onClick={() => setFilterTab('all')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 cursor-pointer ${
              filterTab === 'all' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Active ({activeExpenses.length})
          </button>

          <button
            onClick={() => setFilterTab('drafts')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 cursor-pointer ${
              filterTab === 'drafts' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CloudOff className="w-3.5 h-3.5 text-amber-500" />
            <span>Drafts ({draftExpenses.length})</span>
          </button>

          <button
            onClick={() => setFilterTab('staged')}
            className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 cursor-pointer ${
              filterTab === 'staged' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
            <span>Staged for Export ({stagedExpenses.length})</span>
          </button>

          {failedExpenses.length > 0 && (
            <button
              onClick={() => setFilterTab('failed')}
              className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 cursor-pointer ${
                filterTab === 'failed' ? 'bg-white text-rose-700 shadow-2xs font-bold' : 'text-rose-700 hover:bg-white/60'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              <span>Sync Failed ({failedExpenses.length})</span>
            </button>
          )}

          {isAdmin && pendingRecalls.length > 0 && (
            <button
              onClick={() => setFilterTab('recalls')}
              className={`px-3.5 py-1.5 rounded-md font-semibold transition shrink-0 flex items-center space-x-1.5 cursor-pointer ${
                filterTab === 'recalls' ? 'bg-white text-amber-800 shadow-2xs font-bold' : 'text-amber-800 hover:bg-white/60'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recall Requests ({pendingRecalls.length})</span>
            </button>
          )}

          {exportedExpenses.length > 0 && onNavigateToReports && (
            <button
              type="button"
              onClick={onNavigateToReports}
              className="px-3 py-1.5 rounded-md font-semibold text-xs text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition shrink-0 flex items-center space-x-1.5 cursor-pointer ml-auto"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              <span>Exported Archive ({exportedExpenses.length}) →</span>
            </button>
          )}
        </div>
      </div>

      {/* 5. Bulk Selection Action Bar */}
      {selectedExpenseIds.size > 0 && filterTab !== 'recalls' && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-slate-900 text-white shadow-lg border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-slide-up">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <CheckSquare className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-white">
                  {selectedExpenseIds.size} expense{selectedExpenseIds.size > 1 ? 's' : ''} selected
                </span>
                {sortedList.length > paginatedList.length && selectedExpenseIds.size === paginatedList.length && (
                  <button
                    type="button"
                    onClick={() => setSelectedExpenseIds(new Set(sortedList.map((e) => e.id)))}
                    className="text-[11px] text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
                  >
                    Select all {sortedList.length}
                  </button>
                )}
              </div>
              <span className="text-[11px] text-slate-300 font-mono">
                Batch Total: {formatOMR(selectedTotal)} • Syncs to Zoho Books on Export
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap gap-y-1.5">
            <button
              onClick={() => handleOpenSelectedExport('pdf')}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 transition shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Export & Sync PDF</span>
            </button>

            <button
              onClick={() => handleOpenSelectedExport('csv')}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-semibold text-xs flex items-center space-x-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-700" />
              <span>Export & Sync CSV</span>
            </button>

            <button
              onClick={() => handleBulkStage(true)}
              disabled={isUpdatingStage}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
              <span>Stage</span>
            </button>

            <button
              onClick={() => handleBulkStage(false)}
              disabled={isUpdatingStage}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs border border-slate-700 transition disabled:opacity-50 cursor-pointer"
            >
              Unstage
            </button>

            <button
              onClick={() => setSelectedExpenseIds(new Set())}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition cursor-pointer"
              title="Clear selection"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Select All Visible Helper */}
      {paginatedList.length > 0 && filterTab !== 'recalls' && (
        <div className="flex items-center justify-between text-xs px-1 text-slate-500 font-medium">
          <button
            onClick={handleSelectAllVisible}
            className="flex items-center space-x-1.5 hover:text-slate-900 font-semibold transition cursor-pointer"
          >
            {selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0 ? (
              <>
                <CheckSquare className="w-4 h-4 text-blue-600" />
                <span>Deselect Page</span>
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
              {selectedExpenseIds.size} selected
            </span>
          )}
        </div>
      )}

      {/* 6. Expense Ledger */}
      {sortedList.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <Wallet className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            {filterTab === 'failed'
              ? 'Zero sync errors — all clear!'
              : filterTab === 'staged'
              ? 'No expenses staged for export yet'
              : filterTab === 'drafts'
              ? 'No local draft expenses'
              : 'No active unexported expenses'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {searchQuery.trim()
              ? 'No active expenses match your search filter.'
              : 'Log a new petty cash expense to save it locally. It will stay in your workspace until you export & sync it to Zoho Books.'}
          </p>
          <div className="flex items-center justify-center space-x-2 mt-4">
            <button
              onClick={() => onOpenLogModal(targetEmployee)}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
            >
              + Log Local Expense
            </button>
            {exportedExpenses.length > 0 && onNavigateToReports && (
              <button
                onClick={onNavigateToReports}
                className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition flex items-center space-x-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                <span>View Exported Archive ({exportedExpenses.length})</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Desktop Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <tr>
                  {filterTab !== 'recalls' && (
                    <th className="py-3 px-3.5 w-10">
                      <input
                        type="checkbox"
                        checked={selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0}
                        onChange={handleSelectAllVisible}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="py-3 px-3 w-24">Date</th>
                  <th className="py-3 px-3 w-28">Ref / Inv #</th>
                  <th className="py-3 px-3">Description & Account</th>
                  <th className="py-3 px-3 w-40">Project</th>
                  <th className="py-3 px-3 w-28 text-right">Amount</th>
                  <th className="py-3 px-3 w-36 text-center">Zoho Status</th>
                  <th className="py-3 px-3 w-28 text-center">Stage</th>
                  <th className="py-3 px-3 w-32 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedList.map((exp) => {
                  const isExpSelected = selectedExpenseIds.has(exp.id);
                  const isAlreadyInZoho = exp.sync_status === 'synced' && Boolean(exp.zoho_journal_id);
                  const isModifiedRecalled = Boolean(exp.zoho_journal_id) && exp.sync_status !== 'synced';
                  const isFailed = exp.sync_status === 'failed';
                  const hasReceipt = Boolean(exp.receipt_url || exp.receipt_file_name);
                  const receiptUrl = exp.receipt_url || (exp.receipt_file_name ? `/uploads/${exp.receipt_file_name}` : null);
                  const receiptName = exp.receipt_file_name || 'Receipt Document';

                  return (
                    <tr
                      key={exp.id}
                      className={`hover:bg-slate-50/80 transition ${
                        isExpSelected ? 'bg-blue-50/40' : isFailed ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      {filterTab !== 'recalls' && (
                        <td className="py-3 px-3.5">
                          <input
                            type="checkbox"
                            checked={isExpSelected}
                            onChange={() => handleToggleSelect(exp.id)}
                            className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                      )}

                      <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                        {exp.expense_date}
                      </td>

                      <td className="py-3 px-3">
                        {exp.invoice_number ? (
                          <span className="font-mono text-[11px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            {exp.invoice_number}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 leading-snug line-clamp-1">
                          {exp.description}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center space-x-1.5 flex-wrap">
                          <span>{exp.category_name || 'Other Expenses'}</span>
                          {isAdmin && !selectedEmployeeFilter && exp.employee_name && (
                            <>
                              <span>•</span>
                              <span className="font-medium text-slate-600">{exp.employee_name}</span>
                            </>
                          )}
                          {hasReceipt && (
                            <button
                              type="button"
                              onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                              className="text-blue-600 hover:text-blue-800 inline-flex items-center space-x-0.5 cursor-pointer"
                              title="View receipt attachment"
                            >
                              <Paperclip className="w-3 h-3" />
                              <span className="underline text-[10px]">Receipt</span>
                            </button>
                          )}
                        </div>
                        {isFailed && exp.sync_error && (
                          <div className="text-[10px] text-rose-700 font-medium mt-0.5 line-clamp-1" title={exp.sync_error}>
                            Error: {exp.sync_error}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-slate-600 text-xs">
                        <span className="line-clamp-1" title={exp.project_name || 'General Operations'}>
                          {exp.project_name || 'General Operations'}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                        {formatOMR(exp.amount)}
                      </td>

                      {/* Zoho Sync Status */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {isAlreadyInZoho ? (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                            title={`Already in Zoho Books (ID: ${exp.zoho_journal_id}). Exporting locks it without duplicating.`}
                          >
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>In Zoho</span>
                          </span>
                        ) : isFailed ? (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200"
                            title={exp.sync_error || 'Failed during last export'}
                          >
                            <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                            <span>Sync Failed</span>
                          </span>
                        ) : isModifiedRecalled ? (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200"
                            title="Edited locally after recall — updates Zoho Books on next export"
                          >
                            <RefreshCw className="w-3 h-3 text-indigo-600 shrink-0" />
                            <span>Modified</span>
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200"
                            title="Local draft only — not sent to Zoho Books until exported"
                          >
                            <CloudOff className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>Not in Zoho</span>
                          </span>
                        )}
                      </td>

                      {/* Stage */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        {filterTab === 'recalls' ? (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                            <span>Recall Pending</span>
                          </span>
                        ) : exp.added_to_report ? (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                            <CheckCircle2 className="w-3 h-3 text-blue-600 shrink-0" />
                            <span>Staged</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            <span>Draft</span>
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {filterTab === 'recalls' ? (
                          <div className="flex items-center justify-end space-x-1">
                            <button
                              onClick={() => onApproveRecall && onApproveRecall(exp.id)}
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => onRejectRecall && onRejectRecall(exp.id)}
                              className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end space-x-1">
                            <button
                              type="button"
                              onClick={() => onOpenExportModal([exp], 'pdf')}
                              className="px-2 py-1 rounded text-[10px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition cursor-pointer"
                              title="Export & Sync this expense to Zoho Books"
                            >
                              Export
                            </button>
                            <button
                              onClick={() => onEditExpense && onEditExpense(exp)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                              title="Edit Local Draft"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDeleteExpense && onDeleteExpense(exp)}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete Local Draft"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-2.5">
            {paginatedList.map((exp) => (
              <ExpenseCard
                key={exp.id}
                expense={exp}
                onEdit={onEditExpense}
                onDelete={onDeleteExpense}
                onQuickExport={(item) => onOpenExportModal([item], 'pdf')}
                isSelected={selectedExpenseIds.has(exp.id)}
                onToggleSelect={filterTab !== 'recalls' ? handleToggleSelect : null}
                onViewReceipt={onViewReceipt}
              />
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 px-1 text-xs text-slate-500 font-medium">
              <span>
                Showing {(currentPage - 1) * itemsPerPage + 1}–{Math.min(currentPage * itemsPerPage, sortedList.length)} of {sortedList.length}
              </span>
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                >
                  Previous
                </button>
                <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-800 font-bold">
                  {currentPage} / {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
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
