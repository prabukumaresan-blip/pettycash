import React, { useState, useMemo, useEffect } from 'react';
import {
  Wallet,
  Plus,
  Search,
  CheckSquare,
  Square,
  X,
  Paperclip,
  Printer,
  Download,
  AlertTriangle,
  Edit2,
  Trash2,
  CloudOff,
  UploadCloud
} from 'lucide-react';
import ExpenseCard from '../components/ExpenseCard';
import { formatCurrency, getSettlementStatus, resolveCompanyCurrency } from '../utils/currency';

export default function DashboardView({
  currentEmployee,
  currentUser,
  activeCompany = null,
  employees = [],
  expenses = [],
  zohoStatus = null,
  onOpenLogModal,
  onEditExpense,
  onDeleteExpense,
  onOpenExportModal,
  onViewReceipt
}) {
  const effectiveUser = currentUser || currentEmployee;
  const isAdmin = effectiveUser?.role === 'admin' || Boolean(effectiveUser?.is_super_admin);
  const { code: currencyCode, decimals: currencyDecimals } = resolveCompanyCurrency(activeCompany);
  const fmt = (val, showCode = true, allowNegative = false) =>
    formatCurrency(val, currencyCode, currencyDecimals, showCode, allowNegative);

  const [selectedEmployeeFilter, setSelectedEmployeeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState(new Set());
  const itemsPerPage = 25;

  const targetEmployee = (isAdmin && selectedEmployeeFilter)
    ? employees.find((e) => e.id === selectedEmployeeFilter)
    : currentEmployee;
  const activeAccountOwner = targetEmployee || effectiveUser;

  const isWorkspaceExpense = (e) => {
    if (e.is_exported) return false;
    if (e.sync_status === 'synced' && e.zoho_journal_id && e.recall_status !== 'approved') {
      return false;
    }
    return true;
  };

  // Unexported local expenses only (stored in Supabase — NOT exported/synced to Zoho Books)
  // Legacy already-synced rows (unless explicitly recalled by Admin) belong in Export Center, never Workspace
  const unexportedExpenses = useMemo(() => {
    return (expenses || []).filter((e) => {
      if (!isWorkspaceExpense(e)) return false;
      if (isAdmin && !selectedEmployeeFilter) return true;
      const emp = targetEmployee || currentEmployee;
      if (!emp) return true;
      return (
        e.employee_id === emp.id ||
        (e.employee_name && emp.name && e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim())
      );
    });
  }, [expenses, isAdmin, selectedEmployeeFilter, targetEmployee, currentEmployee]);

  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return unexportedExpenses;
    const q = searchQuery.toLowerCase();
    return unexportedExpenses.filter((e) =>
      (e.description && e.description.toLowerCase().includes(q)) ||
      (e.project_name && e.project_name.toLowerCase().includes(q)) ||
      (e.invoice_number && e.invoice_number.toLowerCase().includes(q)) ||
      (e.employee_name && e.employee_name.toLowerCase().includes(q))
    );
  }, [unexportedExpenses, searchQuery]);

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
    setSelectedEmployeeFilter('');
    setSearchQuery('');
    setSelectedExpenseIds(new Set());
    setCurrentPage(1);
  }, [activeCompany?.id]);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedExpenseIds(new Set());
  }, [searchQuery, selectedEmployeeFilter]);

  // Drop any selected IDs that are no longer in the unexported list
  useEffect(() => {
    const validIds = new Set(unexportedExpenses.map((e) => e.id));
    setSelectedExpenseIds((prev) => {
      let changed = false;
      const next = new Set();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [unexportedExpenses]);

  const totalPages = Math.ceil(sortedList.length / itemsPerPage);
  const paginatedList = sortedList.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const unexportedTotal = unexportedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const selectedExpensesList = useMemo(
    () => unexportedExpenses.filter((e) => selectedExpenseIds.has(e.id)),
    [unexportedExpenses, selectedExpenseIds]
  );
  const selectedTotal = selectedExpensesList.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  const availableBal = parseFloat(activeAccountOwner?.available_balance ?? activeAccountOwner?.current_balance ?? 0);
  const zohoBal = parseFloat(activeAccountOwner?.zoho_balance ?? availableBal);
  const ownerPendingExportTotal = parseFloat(activeAccountOwner?.pending_export_total ?? 0);
  const settlement = getSettlementStatus(availableBal, activeAccountOwner?.name || 'Petty Cash', currencyCode, currencyDecimals);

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

  const handleExportSelected = (format = 'pdf') => {
    if (selectedExpensesList.length === 0) return;
    onOpenExportModal(selectedExpensesList, format);
  };

  return (
    <div className="space-y-5">
      {/* 1. Compact Account Balance & Log Expense Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 text-white shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                {activeAccountOwner?.name || effectiveUser?.name}
              </span>
              {activeAccountOwner?.petty_cash_account_name && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono border border-slate-700">
                  {activeAccountOwner.petty_cash_account_name}
                </span>
              )}
              {zohoStatus?.config?.mock_mode && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-semibold border border-amber-400/30">
                  Sandbox
                </span>
              )}
            </div>

            <div className="flex items-baseline space-x-2.5 flex-wrap gap-y-1">
              <span className="text-3xl font-bold tracking-tight text-white font-mono">
                {settlement.formattedAmount}
              </span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {currencyCode}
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
                {settlement.isEmployeeOwing
                  ? 'You have Balance'
                  : settlement.isCompanyOwing
                  ? 'Company has to pay'
                  : 'Settled'}
              </span>
            </div>

            <div className="flex items-center flex-wrap gap-3 text-[11px] text-slate-400">
              <span>
                Zoho Ledger: <strong className="font-mono text-slate-200">{fmt(zohoBal, true, true)}</strong>
              </span>
              <span>•</span>
              <span>
                Unexported (Local):{' '}
                <strong className="font-mono text-amber-300">
                  {ownerPendingExportTotal > 0 ? `-${fmt(ownerPendingExportTotal)}` : fmt(0)}
                </strong>
              </span>
            </div>
          </div>

          <button
            onClick={() => onOpenLogModal(targetEmployee)}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs shadow-sm flex items-center justify-center space-x-2 transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Log Expense</span>
          </button>
        </div>
      </div>

      {/* 2. Workspace Expense Logs Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-bold text-slate-900 tracking-tight">Expense Logs</h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                {unexportedExpenses.length}
              </span>
              <span className="text-xs font-mono font-bold text-slate-700">
                {fmt(unexportedTotal)}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center space-x-1.5">
              <CloudOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Saved in Supabase only — select logs and click Export to sync with Zoho Books</span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {isAdmin && employees.length > 0 && (
              <select
                value={selectedEmployeeFilter}
                onChange={(e) => setSelectedEmployeeFilter(e.target.value)}
                className="w-full sm:w-48 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="">All Staff ({expenses.filter(isWorkspaceExpense).length})</option>
                {employees.map((emp) => {
                  const count = expenses.filter(
                    (e) =>
                      isWorkspaceExpense(e) &&
                      (e.employee_id === emp.id ||
                        (e.employee_name && emp.name && e.employee_name.toLowerCase().trim() === emp.name.toLowerCase().trim()))
                  ).length;
                  return (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({count})
                    </option>
                  );
                })}
              </select>
            )}

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search description, ref, project..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <button
              type="button"
              onClick={() => handleExportSelected('pdf')}
              disabled={selectedExpenseIds.size === 0}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition shrink-0 ${
                selectedExpenseIds.size > 0
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer'
                  : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>{selectedExpenseIds.size > 0 ? `Export (${selectedExpenseIds.size})` : 'Export'}</span>
            </button>
          </div>
        </div>

        {/* Selection Action Bar (appears only when 1+ logs are checked) */}
        {selectedExpenseIds.size > 0 && (
          <div className="px-4 py-3 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800">
            <div className="flex items-center space-x-2.5 text-xs">
              <CheckSquare className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="font-bold">
                {selectedExpenseIds.size} log{selectedExpenseIds.size === 1 ? '' : 's'} selected
              </span>
              <span className="text-slate-300 font-mono">({fmt(selectedTotal)})</span>
              {sortedList.length > paginatedList.length && selectedExpenseIds.size === paginatedList.length && (
                <button
                  type="button"
                  onClick={() => setSelectedExpenseIds(new Set(sortedList.map((e) => e.id)))}
                  className="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer"
                >
                  Select all {sortedList.length}
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-y-1.5">
              <button
                type="button"
                onClick={() => handleExportSelected('pdf')}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Export PDF & Sync Zoho</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportSelected('csv')}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-semibold text-xs flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-700" />
                <span>Export CSV & Sync Zoho</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedExpenseIds(new Set())}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg transition cursor-pointer"
                title="Clear selection"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Expense Logs List */}
        {sortedList.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Wallet className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              {searchQuery.trim() ? 'No matching expense logs' : 'No unexported expense logs'}
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {searchQuery.trim()
                ? 'Try clearing your search filter.'
                : 'Log a new expense below. It stays in Supabase until you select and export it to Zoho Books.'}
            </p>
            {!searchQuery.trim() && (
              <button
                onClick={() => onOpenLogModal(targetEmployee)}
                className="mt-4 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition cursor-pointer"
              >
                + Log Expense
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        checked={selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0}
                        onChange={handleSelectAllVisible}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3 w-24">Date</th>
                    <th className="py-3 px-3 w-28">Ref / Inv #</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3 w-48">Project</th>
                    <th className="py-3 px-3 w-28 text-right">Amount</th>
                    <th className="py-3 px-4 w-20 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedList.map((exp) => {
                    const isExpSelected = selectedExpenseIds.has(exp.id);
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
                        <td className="py-3 px-4">
                          <input
                            type="checkbox"
                            checked={isExpSelected}
                            onChange={() => handleToggleSelect(exp.id)}
                            className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>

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
                            {isAdmin && !selectedEmployeeFilter && exp.employee_name && (
                              <span className="font-medium text-slate-600">{exp.employee_name}</span>
                            )}
                            {hasReceipt && (
                              <button
                                type="button"
                                onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                                className="text-blue-600 hover:text-blue-800 inline-flex items-center space-x-0.5 cursor-pointer"
                              >
                                <Paperclip className="w-3 h-3" />
                                <span className="underline text-[10px]">Receipt</span>
                              </button>
                            )}
                          </div>
                          {isFailed && exp.sync_error && (
                            <div className="text-[10px] text-rose-700 font-semibold mt-0.5 flex items-center space-x-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span className="line-clamp-1" title={exp.sync_error}>
                                Last export failed: {exp.sync_error}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-slate-600 text-xs">
                          <span className="line-clamp-1" title={exp.project_name || 'General Operations'}>
                            {exp.project_name || 'General Operations'}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {fmt(exp.amount)}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end space-x-1">
                            <button
                              onClick={() => onEditExpense && onEditExpense(exp)}
                              className="p-1.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                              title="Edit"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDeleteExpense && onDeleteExpense(exp)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Select All + Cards */}
            <div className="md:hidden p-3 space-y-2.5 bg-slate-50/50">
              <div className="flex items-center justify-between text-xs px-1 text-slate-500">
                <button
                  onClick={handleSelectAllVisible}
                  className="flex items-center space-x-1.5 font-semibold text-slate-700 cursor-pointer"
                >
                  {selectedExpenseIds.size === paginatedList.length && paginatedList.length > 0 ? (
                    <CheckSquare className="w-4 h-4 text-blue-600" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400" />
                  )}
                  <span>Select All ({paginatedList.length})</span>
                </button>
                {selectedExpenseIds.size > 0 && (
                  <span className="font-semibold text-blue-700">{selectedExpenseIds.size} selected</span>
                )}
              </div>

              {paginatedList.map((exp) => (
                <ExpenseCard
                  key={exp.id}
                  expense={exp}
                  currencyCode={currencyCode}
                  currencyDecimals={currencyDecimals}
                  onEdit={onEditExpense}
                  onDelete={onDeleteExpense}
                  isSelected={selectedExpenseIds.has(exp.id)}
                  onToggleSelect={handleToggleSelect}
                  onViewReceipt={onViewReceipt}
                />
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Showing {(currentPage - 1) * itemsPerPage + 1}–{Math.min(currentPage * itemsPerPage, sortedList.length)} of {sortedList.length}
                </span>
                <div className="flex items-center space-x-1.5">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
