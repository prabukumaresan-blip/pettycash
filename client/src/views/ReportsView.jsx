import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  Download,
  Calendar,
  Search,
  CheckCircle2,
  Printer,
  FileCheck,
  CheckSquare,
  X,
  Lock,
  RotateCcw,
  Paperclip,
  ChevronDown,
  ChevronRight,
  Layers,
  FolderOpen,
  FileText,
  Trash2,
  UploadCloud,
  CloudOff,
  AlertTriangle
} from 'lucide-react';
import { api } from '../utils/api';
import { formatOMR } from '../utils/currency';

export default function ReportsView({
  expenses: allExpenses = [],
  employees = [],
  projects = [],
  currentUser,
  onOpenExportModal,
  onUpdateReportStatus,
  onDeleteExpense,
  onRequestRecall,
  onRefreshData,
  onViewReceipt
}) {
  const isAdmin = currentUser?.role === 'admin';
  const [activeReportTab, setActiveReportTab] = useState('queue'); // 'queue' (Staged ready to export & sync) | 'exported' (Synced Archive) | 'drafts' (Unstaged drafts)
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(!isAdmin && currentUser?.id ? currentUser.id : '');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [search, setSearch] = useState('');

  const [selectedReportIds, setSelectedReportIds] = useState(new Set());
  const [expandedReportIds, setExpandedReportIds] = useState(new Set());
  const [isReprinting, setIsReprinting] = useState(false);
  const [isUpdatingStage, setIsUpdatingStage] = useState(false);
  const [actionFeedback, setActionFeedback] = useState(null);

  const showFeedback = (type, msg) => {
    setActionFeedback({ type, msg });
    setTimeout(() => setActionFeedback(null), 4500);
  };

  const setPresetRange = (preset) => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;

    if (preset === 'month') {
      setStartDate(`${yyyy}-${mm}-01`);
      setEndDate(todayStr);
    } else if (preset === '30days') {
      const past = new Date(Date.now() - 30 * 86400000);
      setStartDate(past.toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else if (preset === 'ytd') {
      setStartDate(`${yyyy}-01-01`);
      setEndDate(todayStr);
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  // Filter expenses based on active tab & filters
  const filteredExpenses = useMemo(() => {
    return (allExpenses || []).filter((e) => {
      if (activeReportTab === 'queue') {
        if (!e.added_to_report || e.is_exported) return false;
      } else if (activeReportTab === 'exported') {
        if (!e.is_exported) return false;
      } else if (activeReportTab === 'drafts') {
        if (e.added_to_report || e.is_exported) return false;
      }

      const effectiveEmpId = selectedEmployeeId || (!isAdmin && currentUser?.id ? currentUser.id : '');
      if (effectiveEmpId) {
        const emp = employees.find((x) => x.id === effectiveEmpId);
        const empName = emp?.name?.toLowerCase().trim();
        const matchesId = e.employee_id === effectiveEmpId;
        const matchesName = empName && e.employee_name && e.employee_name.toLowerCase().trim() === empName;
        if (!matchesId && !matchesName) return false;
      }

      if (selectedProjectId && String(e.project_id) !== String(selectedProjectId)) return false;
      if (startDate && e.expense_date && e.expense_date < startDate) return false;
      if (endDate && e.expense_date && e.expense_date > endDate) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          (e.description && e.description.toLowerCase().includes(q)) ||
          (e.category_name && e.category_name.toLowerCase().includes(q)) ||
          (e.project_name && e.project_name.toLowerCase().includes(q)) ||
          (e.invoice_number && e.invoice_number.toLowerCase().includes(q)) ||
          (e.employee_name && e.employee_name.toLowerCase().includes(q)) ||
          (e.report_id && e.report_id.toLowerCase().includes(q)) ||
          (e.zoho_journal_number && e.zoho_journal_number.toLowerCase().includes(q));
        if (!match) return false;
      }

      return true;
    });
  }, [allExpenses, activeReportTab, selectedEmployeeId, isAdmin, currentUser, employees, selectedProjectId, startDate, endDate, search]);

  // Group filtered expenses into Statement Packages
  const reports = useMemo(() => {
    if (!filteredExpenses.length) return [];

    const reportMap = new Map();

    filteredExpenses.forEach((exp) => {
      const empId = exp.employee_id || 'general';
      const empName = exp.employee_name || 'Staff Account';
      const empCode = exp.employee_code || employees.find((x) => x.id === empId)?.employee_code || '';
      const expDate = exp.expense_date || '';
      const cleanCode = empCode.replace(/[^a-zA-Z0-9]/g, '') || empName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'EMP';

      let groupKey;
      let reportNumber;
      let title;
      let status;

      if (exp.is_exported) {
        if (exp.report_id) {
          groupKey = `REP_${exp.report_id}`;
          reportNumber = exp.report_id;
        } else {
          const dClean = (expDate || 'ARCHIVE').replace(/-/g, '');
          const pTag = exp.project_name ? exp.project_name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5) : '';
          groupKey = pTag ? `EXP_${empId}_${dClean}_${pTag}` : `EXP_${empId}_${dClean}`;
          reportNumber = pTag ? `REP-${cleanCode}-${dClean}-${pTag}` : `REP-${cleanCode}-${dClean}`;
        }
        title = `Exported Statement — ${empName}`;
        status = 'exported';
      } else if (exp.added_to_report) {
        const dClean = (expDate || 'QUEUE').replace(/-/g, '');
        groupKey = `QUEUE_${empId}_${dClean.slice(0, 6)}`;
        reportNumber = `CLM-${cleanCode}-${dClean.slice(0, 6)}`;
        title = `Staged Claim Package — ${empName}`;
        status = 'ready';
      } else {
        const dClean = (expDate || 'DRAFT').replace(/-/g, '');
        groupKey = `DRAFT_${empId}_${dClean.slice(0, 6)}`;
        reportNumber = `DRF-${cleanCode}-${dClean.slice(0, 6)}`;
        title = `Unstaged Local Drafts — ${empName}`;
        status = 'draft';
      }

      if (!reportMap.has(groupKey)) {
        reportMap.set(groupKey, {
          id: groupKey,
          reportNumber,
          title,
          employee_id: empId,
          employee_name: empName,
          employee_code: empCode,
          status,
          exported_at: exp.exported_at || null,
          minDate: expDate,
          maxDate: expDate,
          expenses: [],
          totalAmount: 0,
          syncedCount: 0,
          unsyncedCount: 0,
          failedCount: 0,
          hasReceiptsCount: 0
        });
      }

      const rep = reportMap.get(groupKey);
      rep.expenses.push(exp);
      rep.totalAmount += parseFloat(exp.amount || 0);
      if (exp.sync_status === 'synced' && exp.zoho_journal_id) rep.syncedCount += 1;
      else if (exp.sync_status === 'failed') rep.failedCount += 1;
      else rep.unsyncedCount += 1;
      if (exp.receipt_url || exp.receipt_file_name) rep.hasReceiptsCount += 1;
      if (expDate && (!rep.minDate || expDate < rep.minDate)) rep.minDate = expDate;
      if (expDate && (!rep.maxDate || expDate > rep.maxDate)) rep.maxDate = expDate;
      if (exp.exported_at && (!rep.exported_at || exp.exported_at > rep.exported_at)) rep.exported_at = exp.exported_at;
    });

    return Array.from(reportMap.values()).sort((a, b) => {
      const dateA = a.exported_at || a.maxDate || '';
      const dateB = b.exported_at || b.maxDate || '';
      return dateB.localeCompare(dateA);
    });
  }, [filteredExpenses, employees]);

  // Tab badge counts (always visible regardless of active tab)
  const tabCounts = useMemo(() => {
    const scoped = (allExpenses || []).filter(e => {
      const effectiveEmpId = selectedEmployeeId || (!isAdmin && currentUser?.id ? currentUser.id : '');
      if (!effectiveEmpId) return true;
      return e.employee_id === effectiveEmpId;
    });
    return {
      queue: scoped.filter(e => e.added_to_report && !e.is_exported).length,
      exported: scoped.filter(e => e.is_exported).length,
      drafts: scoped.filter(e => !e.added_to_report && !e.is_exported).length
    };
  }, [allExpenses, selectedEmployeeId, isAdmin, currentUser]);

  const selectedReports = useMemo(() => reports.filter((r) => selectedReportIds.has(r.id)), [reports, selectedReportIds]);
  const selectedTotal = selectedReports.reduce((sum, r) => sum + r.totalAmount, 0);
  const selectedVouchersCount = selectedReports.reduce((sum, r) => sum + r.expenses.length, 0);

  const totalAmountAll = filteredExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const totalSyncedAll = filteredExpenses.filter((e) => e.sync_status === 'synced' && e.zoho_journal_id).length;

  const handleToggleSelectReport = (reportId) => {
    setSelectedReportIds((prev) => {
      const next = new Set(prev);
      if (next.has(reportId)) next.delete(reportId);
      else next.add(reportId);
      return next;
    });
  };

  const handleSelectAllReports = () => {
    if (selectedReportIds.size === reports.length && reports.length > 0) {
      setSelectedReportIds(new Set());
    } else {
      setSelectedReportIds(new Set(reports.map((r) => r.id)));
    }
  };

  const toggleExpandReport = (reportId) => {
    setExpandedReportIds((prev) => {
      const next = new Set(prev);
      if (next.has(reportId)) next.delete(reportId);
      else next.add(reportId);
      return next;
    });
  };

  // Export & Sync for unexported reports (opens ExportSyncModal!), OR Direct Re-print for archived reports!
  const handleReportExportAction = async (targetExpenses, format = 'pdf', reportNumber = null, isAlreadyExported = false) => {
    if (!targetExpenses || targetExpenses.length === 0) {
      showFeedback('error', 'No expenses available to export.');
      return;
    }

    if (isAlreadyExported) {
      // Re-print archived report directly — zero Zoho sync needed!
      setIsReprinting(true);
      try {
        const filters = {
          report_id: reportNumber || targetExpenses[0]?.report_id,
          is_reprint: 'true',
          mark_exported: 'false'
        };
        if (format === 'pdf') {
          await api.downloadPdfReport(filters, targetExpenses);
        } else {
          await api.downloadCsvReport(filters, targetExpenses);
        }
        showFeedback('success', `Downloaded archive copy (${format.toUpperCase()}) for ${reportNumber || 'selected statements'}.`);
      } catch (err) {
        showFeedback('error', `Re-print failed: ${err.message}`);
      } finally {
        setIsReprinting(false);
      }
      return;
    }

    // Unexported expenses: MUST go through ExportSyncModal to sync to Zoho Books first!
    if (onOpenExportModal) {
      onOpenExportModal(targetExpenses, format, reportNumber);
      setSelectedReportIds(new Set());
    }
  };

  const handleBulkAction = (format) => {
    const targetReps = selectedReportIds.size > 0 ? selectedReports : reports;
    const targetExpenses = targetReps.flatMap((r) => r.expenses);
    const singleRepId = targetReps.length === 1 ? targetReps[0].reportNumber : null;
    handleReportExportAction(targetExpenses, format, singleRepId, activeReportTab === 'exported');
  };

  const handleBulkStageToggle = async (stageFlag) => {
    if (!onUpdateReportStatus || selectedReports.length === 0) return;
    setIsUpdatingStage(true);
    try {
      const ids = selectedReports.flatMap((r) => r.expenses.map((e) => e.id));
      await onUpdateReportStatus(ids, stageFlag);
      setSelectedReportIds(new Set());
    } finally {
      setIsUpdatingStage(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Export Center & Zoho Sync Archive
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Exporting staged claim packages automatically syncs them to Zoho Books, locks them, and generates official PDF/CSV statements
          </p>
        </div>

        <div className="flex items-center space-x-2 flex-wrap gap-y-2">
          <button
            onClick={() => handleBulkAction('csv')}
            disabled={reports.length === 0 || isReprinting}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition flex items-center space-x-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>{activeReportTab === 'exported' ? 'Re-export CSV' : 'Export & Sync CSV'}</span>
          </button>

          <button
            onClick={() => handleBulkAction('pdf')}
            disabled={reports.length === 0 || isReprinting}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-xs transition flex items-center space-x-1.5 disabled:opacity-40 cursor-pointer ${
              activeReportTab === 'exported'
                ? 'bg-slate-900 hover:bg-slate-800 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {activeReportTab === 'exported' ? (
              <Printer className="w-3.5 h-3.5" />
            ) : (
              <UploadCloud className="w-3.5 h-3.5" />
            )}
            <span>
              {activeReportTab === 'exported' ? 'Re-print PDF' : 'Export & Sync PDF'}
            </span>
          </button>
        </div>
      </div>

      {/* 2. Filters */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs font-semibold">
          <span className="text-slate-400 text-[11px] uppercase tracking-wider mr-1">Presets:</span>
          {[
            { id: 'month', label: 'This Month' },
            { id: '30days', label: 'Last 30 Days' },
            { id: 'ytd', label: 'Year to Date' },
            { id: 'all', label: 'All Dates' }
          ].map((p) => (
            <button
              key={p.id}
              onClick={() => setPresetRange(p.id)}
              className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div>
            <label className="block text-slate-500 font-semibold mb-1">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
            />
          </div>
          <div>
            <label className="block text-slate-500 font-semibold mb-1">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
            />
          </div>
          <div>
            <label className="block text-slate-500 font-semibold mb-1">{isAdmin ? 'Staff Account' : 'Account Holder'}</label>
            {isAdmin ? (
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium truncate"
              >
                <option value="">All Staff Accounts</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employee_code})
                  </option>
                ))}
              </select>
            ) : (
              <div className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-semibold truncate">
                {currentUser?.name}
              </div>
            )}
          </div>
          <div>
            <label className="block text-slate-500 font-semibold mb-1">Project</label>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium truncate"
            >
              <option value="">All Projects</option>
              {projects.map((proj) => (
                <option key={proj.project_id} value={proj.project_id}>
                  {proj.project_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-500 font-semibold mb-1">Search</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Report #, invoice, desc..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Amount</span>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{formatOMR(totalAmountAll)}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Statement Batches</span>
          <div className="text-xl font-bold font-mono text-blue-700 mt-1">{reports.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Vouchers</span>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{filteredExpenses.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Synced in Zoho</span>
          <div className="text-xl font-bold font-mono text-emerald-700 mt-1">
            {totalSyncedAll} <span className="text-xs font-normal text-slate-400">/ {filteredExpenses.length}</span>
          </div>
        </div>
      </div>

      {actionFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <span>{actionFeedback.msg}</span>
          <button onClick={() => setActionFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4. Report Tabs & Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 sm:px-5 pt-2.5 bg-slate-50 flex-wrap gap-2">
          <div className="flex items-center space-x-1 sm:space-x-2 overflow-x-auto text-xs">
            <button
              onClick={() => {
                setActiveReportTab('queue');
                setSelectedReportIds(new Set());
              }}
              className={`px-3.5 py-2 font-semibold border-b-2 transition flex items-center space-x-2 cursor-pointer ${
                activeReportTab === 'queue'
                  ? 'border-blue-600 text-slate-900 bg-white font-bold rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5 text-blue-600" />
              <span>Export Queue (Staged)</span>
              <span className="px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded font-mono text-[10px]">
                {tabCounts.queue}
              </span>
            </button>

            <button
              onClick={() => {
                setActiveReportTab('exported');
                setSelectedReportIds(new Set());
              }}
              className={`px-3.5 py-2 font-semibold border-b-2 transition flex items-center space-x-2 cursor-pointer ${
                activeReportTab === 'exported'
                  ? 'border-emerald-600 text-slate-900 bg-white font-bold rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              <span>Exported Archive (Synced)</span>
              <span className="px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded font-mono text-[10px]">
                {tabCounts.exported}
              </span>
            </button>

            <button
              onClick={() => {
                setActiveReportTab('drafts');
                setSelectedReportIds(new Set());
              }}
              className={`px-3.5 py-2 font-semibold border-b-2 transition flex items-center space-x-2 cursor-pointer ${
                activeReportTab === 'drafts'
                  ? 'border-amber-500 text-slate-900 bg-white font-bold rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <CloudOff className="w-3.5 h-3.5 text-amber-600" />
              <span>Unstaged Drafts</span>
              <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded font-mono text-[10px]">
                {tabCounts.drafts}
              </span>
            </button>
          </div>

          <div className="pb-2">
            <button
              type="button"
              onClick={() => {
                if (expandedReportIds.size === reports.length && reports.length > 0) {
                  setExpandedReportIds(new Set());
                } else {
                  setExpandedReportIds(new Set(reports.map((r) => r.id)));
                }
              }}
              disabled={reports.length === 0}
              className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-40"
            >
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              <span>{expandedReportIds.size === reports.length && reports.length > 0 ? 'Collapse All' : 'Expand All'}</span>
            </button>
          </div>
        </div>

        {/* Context Banner */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 text-[11px]">
          {activeReportTab === 'queue' && (
            <span className="text-blue-800 font-medium">
              Staged expenses below are still <strong>local only (not yet in Zoho Books)</strong>. Click <strong>Export & Sync</strong> to push them to Zoho Books and archive the statement.
            </span>
          )}
          {activeReportTab === 'exported' && (
            <span className="text-emerald-800 font-medium">
              Official Archive: Every statement below has been synced to Zoho Books and locked. Re-print PDF or CSV anytime without re-syncing.
            </span>
          )}
          {activeReportTab === 'drafts' && (
            <span className="text-amber-800 font-medium">
              Unstaged Local Drafts: Stage these into the Export Queue or export & sync them directly.
            </span>
          )}
        </div>

        {/* Bulk Action Bar */}
        {selectedReportIds.size > 0 && (
          <div className="p-3 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 text-xs">
            <div className="flex items-center space-x-2.5">
              <CheckSquare className="w-4 h-4 text-blue-400" />
              <span className="font-bold">{selectedReportIds.size} batch(es) selected</span>
              <span className="text-slate-300 font-mono">
                ({selectedVouchersCount} vouchers • {formatOMR(selectedTotal)})
              </span>
            </div>
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <button
                onClick={() => handleBulkAction('pdf')}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
              >
                {activeReportTab === 'exported' ? 'Re-print Selected PDF' : 'Export & Sync PDF'}
              </button>
              <button
                onClick={() => handleBulkAction('csv')}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-semibold cursor-pointer"
              >
                {activeReportTab === 'exported' ? 'Re-export CSV' : 'Export & Sync CSV'}
              </button>
              {activeReportTab === 'drafts' && (
                <button
                  onClick={() => handleBulkStageToggle(true)}
                  disabled={isUpdatingStage}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold cursor-pointer"
                >
                  Move to Export Queue
                </button>
              )}
              {activeReportTab === 'queue' && (
                <button
                  onClick={() => handleBulkStageToggle(false)}
                  disabled={isUpdatingStage}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 font-semibold cursor-pointer"
                >
                  Unstage to Drafts
                </button>
              )}
              <button onClick={() => setSelectedReportIds(new Set())} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-3.5 w-10">
                  <input
                    type="checkbox"
                    checked={selectedReportIds.size === reports.length && reports.length > 0}
                    onChange={handleSelectAllReports}
                    className="w-4 h-4 rounded text-blue-600 border-slate-300 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3 w-48">Statement Ref</th>
                <th className="py-3 px-3">Statement Title & Date Range</th>
                <th className="py-3 px-3 w-36">Staff</th>
                <th className="py-3 px-3 w-28 text-center">Vouchers</th>
                <th className="py-3 px-3 w-32 text-right">Total</th>
                <th className="py-3 px-3 w-36 text-center">Zoho Status</th>
                <th className="py-3 px-3 w-44 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reports.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="max-w-md mx-auto py-3">
                      <FileCheck className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <p className="font-bold text-slate-900 text-sm">No statements in this tab</p>
                      <p className="text-xs text-slate-500 mt-1">
                        {activeReportTab === 'queue'
                          ? 'Stage expenses from your Workspace (or from Unstaged Drafts) to compile a claim package ready for export & Zoho sync.'
                          : activeReportTab === 'exported'
                          ? 'Once you export & sync expenses, their locked official statements appear here.'
                          : 'All drafts are either staged in the Export Queue or already exported.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                reports.map((report) => {
                  const isSelected = selectedReportIds.has(report.id);
                  const isExpanded = expandedReportIds.has(report.id);
                  const isExported = report.status === 'exported';

                  return (
                    <React.Fragment key={report.id}>
                      <tr
                        className={`hover:bg-slate-50/80 transition cursor-pointer select-none ${
                          isSelected ? 'bg-blue-50/40' : isExpanded ? 'bg-slate-50/60' : ''
                        }`}
                        onClick={(e) => {
                          if (['INPUT', 'BUTTON', 'A', 'SVG', 'PATH'].includes(e.target.tagName)) return;
                          toggleExpandReport(report.id);
                        }}
                      >
                        <td className="py-3 px-3.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectReport(report.id)}
                            className="w-4 h-4 rounded text-blue-600 border-slate-300 cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center space-x-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpandReport(report.id);
                              }}
                              className="p-1 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-800 cursor-pointer"
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <span className="font-mono font-bold text-[11px] text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                              {report.reportNumber}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-900">{report.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center space-x-2 flex-wrap gap-y-1">
                            <span className="inline-flex items-center space-x-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>
                                {report.minDate === report.maxDate ? report.minDate : `${report.minDate} → ${report.maxDate}`}
                              </span>
                            </span>
                            {report.exported_at && (
                              <span className="text-emerald-700 font-medium">
                                • Exported {new Date(report.exported_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{report.employee_name}</div>
                          {report.employee_code && (
                            <div className="text-[10px] text-slate-400 font-mono">{report.employee_code}</div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => toggleExpandReport(report.id)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 cursor-pointer"
                          >
                            <FileText className="w-3 h-3 text-slate-500" />
                            <span>{report.expenses.length}</span>
                            {report.hasReceiptsCount > 0 && <Paperclip className="w-3 h-3 text-blue-600" />}
                          </button>
                        </td>

                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {formatOMR(report.totalAmount)}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {isExported ? (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              <span>{report.syncedCount}/{report.expenses.length} Synced</span>
                            </span>
                          ) : report.failedCount > 0 ? (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200">
                              <AlertTriangle className="w-3 h-3 text-rose-600" />
                              <span>{report.failedCount} Failed</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                              <CloudOff className="w-3 h-3 text-amber-600" />
                              <span>Syncs on Export</span>
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleReportExportAction(report.expenses, 'pdf', report.reportNumber, isExported)}
                              disabled={isReprinting}
                              className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                                isExported
                                  ? 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-200'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                              }`}
                            >
                              {isExported ? <Printer className="w-3 h-3" /> : <UploadCloud className="w-3 h-3" />}
                              <span>{isExported ? 'Re-print' : 'Export & Sync'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleReportExportAction(report.expenses, 'csv', report.reportNumber, isExported)}
                              disabled={isReprinting}
                              className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
                              title={isExported ? 'Re-export CSV' : 'Export & Sync CSV'}
                            >
                              <Download className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Vouchers Drawer */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70 border-b border-slate-200">
                          <td colSpan={8} className="p-3 sm:p-4">
                            <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                              <div className="px-4 py-2 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                                <div className="flex items-center space-x-2">
                                  <FolderOpen className="w-4 h-4 text-slate-600" />
                                  <span className="font-bold text-slate-800 text-xs">
                                    Vouchers in {report.reportNumber}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    ({report.expenses.length} items • {formatOMR(report.totalAmount)})
                                  </span>
                                </div>
                              </div>

                              <table className="w-full text-left text-xs text-slate-700">
                                <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                  <tr>
                                    <th className="py-2 px-3 w-24">Date</th>
                                    <th className="py-2 px-3 w-28">Ref / Inv #</th>
                                    <th className="py-2 px-3">Description & Account</th>
                                    <th className="py-2 px-3 w-36">Project</th>
                                    <th className="py-2 px-3 w-28 text-right">Amount</th>
                                    <th className="py-2 px-3 w-32 text-center">Zoho Voucher</th>
                                    <th className="py-2 px-3 w-16 text-center">Doc</th>
                                    <th className="py-2 px-3 w-28 text-center">Action</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {report.expenses.map((exp) => {
                                    const hasReceipt = Boolean(exp.receipt_url || exp.receipt_file_name);
                                    const receiptUrl = exp.receipt_url || (exp.receipt_file_name ? `/uploads/${exp.receipt_file_name}` : null);
                                    const receiptName = exp.receipt_file_name || 'Receipt Document';

                                    return (
                                      <tr key={exp.id} className="hover:bg-slate-50/60">
                                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{exp.expense_date}</td>
                                        <td className="py-2 px-3 font-mono text-[10px] text-slate-700">{exp.invoice_number || '—'}</td>
                                        <td className="py-2 px-3">
                                          <div className="font-semibold text-slate-900 line-clamp-1">{exp.description}</div>
                                          <div className="text-[10px] text-slate-500">{exp.category_name || 'Other Expenses'}</div>
                                        </td>
                                        <td className="py-2 px-3 text-slate-600 line-clamp-1">{exp.project_name || 'General'}</td>
                                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                          {formatOMR(exp.amount)}
                                        </td>
                                        <td className="py-2 px-3 text-center whitespace-nowrap">
                                          {exp.sync_status === 'synced' && exp.zoho_journal_id ? (
                                            <span
                                              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono"
                                              title={`Zoho Expense ID: ${exp.zoho_journal_id}`}
                                            >
                                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                              <span>
                                                {exp.zoho_journal_number && exp.zoho_journal_number !== 'N/A'
                                                  ? `#${exp.zoho_journal_number}`
                                                  : `...${String(exp.zoho_journal_id).slice(-6)}`}
                                              </span>
                                            </span>
                                          ) : exp.sync_status === 'failed' ? (
                                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-800 border border-rose-200" title={exp.sync_error}>
                                              <AlertTriangle className="w-3 h-3 text-rose-600" />
                                              <span>Failed</span>
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                                              <CloudOff className="w-3 h-3 text-amber-600" />
                                              <span>Not Synced</span>
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-2 px-3 text-center">
                                          {hasReceipt ? (
                                            <button
                                              type="button"
                                              onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                                              className="p-1 rounded text-blue-600 hover:bg-blue-50 cursor-pointer"
                                              title="View Receipt"
                                            >
                                              <Paperclip className="w-3.5 h-3.5" />
                                            </button>
                                          ) : (
                                            <span className="text-slate-300">—</span>
                                          )}
                                        </td>
                                        <td className="py-2 px-3 text-center whitespace-nowrap">
                                          <div className="flex items-center justify-center space-x-1">
                                            {exp.is_exported ? (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => handleReportExportAction([exp], 'pdf', report.reportNumber, true)}
                                                  className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 cursor-pointer"
                                                  title="Re-print voucher PDF"
                                                >
                                                  Re-print
                                                </button>
                                                {onRequestRecall && (
                                                  <button
                                                    type="button"
                                                    onClick={() => onRequestRecall(exp)}
                                                    className="p-1 rounded text-slate-500 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                                    title={isAdmin ? 'Admin Unlock / Recall' : 'Request Unlock / Recall'}
                                                  >
                                                    <RotateCcw className="w-3.5 h-3.5" />
                                                  </button>
                                                )}
                                              </>
                                            ) : (
                                              onDeleteExpense && (
                                                <button
                                                  type="button"
                                                  onClick={async () => {
                                                    await onDeleteExpense(exp);
                                                    if (onRefreshData) onRefreshData();
                                                  }}
                                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                                  title="Delete draft voucher"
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
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
