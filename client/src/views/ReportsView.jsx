import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  Download,
  Calendar,
  Search,
  CheckCircle2,
  Printer,
  Eye,
  X,
  Lock,
  RotateCcw,
  Paperclip,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FileSpreadsheet
} from 'lucide-react';
import { api } from '../utils/api';
import { formatCurrency, resolveCompanyCurrency } from '../utils/currency';

export default function ReportsView({
  expenses: allExpenses = [],
  employees = [],
  currentUser,
  activeCompany = null,
  onRequestRecall,
  onViewReceipt
}) {
  const isAdmin = currentUser?.role === 'admin' || Boolean(currentUser?.is_super_admin);
  const { code: currencyCode, decimals: currencyDecimals } = resolveCompanyCurrency(activeCompany);
  const fmt = (val) => formatCurrency(val, currencyCode, currencyDecimals);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(!isAdmin && currentUser?.id ? currentUser.id : '');
  const [search, setSearch] = useState('');

  const [expandedFileIds, setExpandedFileIds] = useState(new Set());
  const [busyFileId, setBusyFileId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Inline PDF Preview Modal state
  const [pdfPreview, setPdfPreview] = useState(null); // { title, url, report }

  useEffect(() => {
    if (isAdmin) setSelectedEmployeeId('');
    setExpandedFileIds(new Set());
  }, [activeCompany?.id, isAdmin]);

  // Clean up object URL when closing PDF preview
  useEffect(() => {
    return () => {
      if (pdfPreview?.url) {
        window.URL.revokeObjectURL(pdfPreview.url);
      }
    };
  }, [pdfPreview]);

  const showFeedback = (type, msg) => {
    setFeedback({ type, msg });
    setTimeout(() => setFeedback(null), 4000);
  };

  // Exported (or legacy already-synced & non-recalled) expenses belong in Export Center
  const exportedExpenses = useMemo(() => {
    return (allExpenses || []).filter((e) => {
      const isLegacySynced = e.sync_status === 'synced' && Boolean(e.zoho_journal_id) && e.recall_status !== 'approved';
      if (!e.is_exported && !isLegacySynced) return false;

      const effectiveEmpId = selectedEmployeeId || (!isAdmin && currentUser?.id ? currentUser.id : '');
      if (effectiveEmpId) {
        const emp = employees.find((x) => x.id === effectiveEmpId);
        const empName = emp?.name?.toLowerCase().trim();
        const matchesId = e.employee_id === effectiveEmpId;
        const matchesName = empName && e.employee_name && e.employee_name.toLowerCase().trim() === empName;
        if (!matchesId && !matchesName) return false;
      }

      if (startDate && e.expense_date && e.expense_date < startDate) return false;
      if (endDate && e.expense_date && e.expense_date > endDate) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          (e.report_id && e.report_id.toLowerCase().includes(q)) ||
          (e.description && e.description.toLowerCase().includes(q)) ||
          (e.project_name && e.project_name.toLowerCase().includes(q)) ||
          (e.invoice_number && e.invoice_number.toLowerCase().includes(q)) ||
          (e.employee_name && e.employee_name.toLowerCase().includes(q)) ||
          (e.zoho_journal_number && e.zoho_journal_number.toLowerCase().includes(q));
        if (!match) return false;
      }

      return true;
    });
  }, [allExpenses, selectedEmployeeId, isAdmin, currentUser, employees, startDate, endDate, search]);

  // Group exported expenses into Exported Files (by report_id, or Employee + Export/Expense Date for legacy rows)
  const exportedFiles = useMemo(() => {
    const map = new Map();

    exportedExpenses.forEach((exp) => {
      const empId = exp.employee_id || 'general';
      const empName = exp.employee_name || 'Staff Account';
      const empCode = exp.employee_code || employees.find((x) => x.id === empId)?.employee_code || '';
      const expDate = exp.expense_date || '';
      const cleanCode = empCode.replace(/[^a-zA-Z0-9]/g, '') || empName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6) || 'EMP';

      let fileKey;
      let fileNumber;
      if (exp.report_id) {
        fileKey = `FILE_${exp.report_id}`;
        fileNumber = exp.report_id;
      } else {
        const dClean = (expDate || (exp.exported_at ? exp.exported_at.substring(0, 10) : 'ARCHIVE')).replace(/-/g, '');
        fileKey = `FILE_${empId}_${dClean}`;
        fileNumber = `REP-${cleanCode}-${dClean}`;
      }

      if (!map.has(fileKey)) {
        map.set(fileKey, {
          id: fileKey,
          fileNumber,
          fileName: `${fileNumber}.pdf`,
          employee_id: empId,
          employee_name: empName,
          employee_code: empCode,
          exported_at: exp.exported_at || null,
          minDate: expDate,
          maxDate: expDate,
          expenses: [],
          totalAmount: 0,
          syncedCount: 0
        });
      }

      const file = map.get(fileKey);
      file.expenses.push(exp);
      file.totalAmount += parseFloat(exp.amount || 0);
      if (exp.sync_status === 'synced' && exp.zoho_journal_id) file.syncedCount += 1;
      if (expDate && (!file.minDate || expDate < file.minDate)) file.minDate = expDate;
      if (expDate && (!file.maxDate || expDate > file.maxDate)) file.maxDate = expDate;
      if (exp.exported_at && (!file.exported_at || exp.exported_at > file.exported_at)) {
        file.exported_at = exp.exported_at;
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      const dateA = a.exported_at || a.maxDate || '';
      const dateB = b.exported_at || b.maxDate || '';
      return dateB.localeCompare(dateA);
    });
  }, [exportedExpenses, employees]);

  const totalAmountAll = exportedExpenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  const toggleExpand = (id) => {
    setExpandedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Preview PDF inline in modal
  const handlePreviewFile = async (file) => {
    setBusyFileId(file.id);
    try {
      const blobUrl = await api.previewPdfReport(
        { report_id: file.fileNumber, is_reprint: 'true', mark_exported: 'false', inline: 'true' },
        file.expenses
      );
      if (pdfPreview?.url) window.URL.revokeObjectURL(pdfPreview.url);
      setPdfPreview({
        title: file.fileName,
        url: blobUrl,
        file
      });
    } catch (err) {
      showFeedback('error', `Could not open preview: ${err.message}`);
    } finally {
      setBusyFileId(null);
    }
  };

  // Download PDF or CSV
  const handleDownloadFile = async (file, format = 'pdf') => {
    setBusyFileId(file.id);
    try {
      const filters = {
        report_id: file.fileNumber,
        is_reprint: 'true',
        mark_exported: 'false'
      };
      if (format === 'pdf') {
        await api.downloadPdfReport(filters, file.expenses);
      } else {
        await api.downloadCsvReport(filters, file.expenses);
      }
      showFeedback('success', `Downloaded ${file.fileNumber}.${format}`);
    } catch (err) {
      showFeedback('error', `Download failed: ${err.message}`);
    } finally {
      setBusyFileId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Export Center</h2>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
              {exportedFiles.length} file{exportedFiles.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            View, preview, and download exported petty cash statements synced to Zoho Books
          </p>
        </div>

        <div className="flex items-center space-x-4 text-right">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Total Exported
            </span>
            <span className="text-lg font-bold font-mono text-slate-900">
              {fmt(totalAmountAll)}
            </span>
          </div>
          <div className="pl-4 border-l border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Vouchers
            </span>
            <span className="text-lg font-bold font-mono text-emerald-700">
              {exportedExpenses.length}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Compact Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="block text-slate-500 font-semibold mb-1">Search Exported Files</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="File #, description, invoice..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-slate-500 font-semibold mb-1">
            {isAdmin ? 'Staff Account' : 'Account Holder'}
          </label>
          {isAdmin ? (
            <select
              value={selectedEmployeeId}
              onChange={(e) => setSelectedEmployeeId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
            >
              <option value="">All Staff</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({emp.employee_code})
                </option>
              ))}
            </select>
          ) : (
            <div className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 font-semibold">
              {currentUser?.name}
            </div>
          )}
        </div>

        <div>
          <label className="block text-slate-500 font-semibold mb-1">From Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
          />
        </div>

        <div>
          <label className="block text-slate-500 font-semibold mb-1">To Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-900 font-medium"
          />
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. Exported Files List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {exportedFiles.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Lock className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">No exported files found</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Select expense logs in <strong>Workspace</strong> and click <strong>Export</strong> to sync them with Zoho Books and create an exported file here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Exported File</th>
                  <th className="py-3 px-3 w-36">Staff</th>
                  <th className="py-3 px-3 w-36">Exported Date</th>
                  <th className="py-3 px-3 w-24 text-center">Logs</th>
                  <th className="py-3 px-3 w-32 text-right">Total ({currencyCode})</th>
                  <th className="py-3 px-3 w-32 text-center">Zoho Sync</th>
                  <th className="py-3 px-4 w-56 text-right">File Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {exportedFiles.map((file) => {
                  const isExpanded = expandedFileIds.has(file.id);
                  const isBusy = busyFileId === file.id;

                  return (
                    <React.Fragment key={file.id}>
                      <tr
                        className={`hover:bg-slate-50/80 transition cursor-pointer select-none ${
                          isExpanded ? 'bg-slate-50/70' : ''
                        }`}
                        onClick={(e) => {
                          if (['BUTTON', 'A', 'SVG', 'PATH'].includes(e.target.tagName)) return;
                          toggleExpand(file.id);
                        }}
                      >
                        <td className="py-3.5 px-4">
                          <div className="flex items-center space-x-2.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(file.id);
                              }}
                              className="p-1 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-800 cursor-pointer"
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-slate-900 text-xs">{file.fileName}</div>
                              <div className="text-[11px] text-slate-500 flex items-center space-x-1 mt-0.5">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span>
                                  {file.minDate === file.maxDate ? file.minDate : `${file.minDate} → ${file.maxDate}`}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{file.employee_name}</div>
                          {file.employee_code && (
                            <div className="text-[10px] text-slate-400 font-mono">{file.employee_code}</div>
                          )}
                        </td>

                        <td className="py-3.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {file.exported_at
                            ? new Date(file.exported_at).toLocaleDateString('en-GB', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric'
                              })
                            : file.maxDate || '—'}
                        </td>

                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            {file.expenses.length}
                          </span>
                        </td>

                        <td className="py-3.5 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          {fmt(file.totalAmount)}
                        </td>

                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>
                              {file.syncedCount}/{file.expenses.length} Synced
                            </span>
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handlePreviewFile(file)}
                              disabled={isBusy}
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white transition cursor-pointer disabled:opacity-50"
                              title="View exported PDF file"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDownloadFile(file, 'pdf')}
                              disabled={isBusy}
                              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 transition cursor-pointer disabled:opacity-50"
                              title="Download PDF"
                            >
                              <Printer className="w-3 h-3 text-slate-500" />
                              <span>PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDownloadFile(file, 'csv')}
                              disabled={isBusy}
                              className="inline-flex items-center space-x-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition cursor-pointer disabled:opacity-50"
                              title="Download CSV"
                            >
                              <Download className="w-3 h-3 text-slate-500" />
                              <span>CSV</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Drawer: Vouchers inside this Exported File */}
                      {isExpanded && (
                        <tr className="bg-slate-50/80 border-b border-slate-200">
                          <td colSpan={7} className="p-3 sm:p-4">
                            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                              <div className="px-4 py-2 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between">
                                <div className="flex items-center space-x-2 text-xs">
                                  <FolderOpen className="w-4 h-4 text-slate-600" />
                                  <span className="font-bold text-slate-800">
                                    Expense Logs in {file.fileName}
                                  </span>
                                  <span className="text-slate-500">
                                    ({file.expenses.length} items • {fmt(file.totalAmount)})
                                  </span>
                                </div>
                              </div>

                              <table className="w-full text-left text-xs text-slate-700">
                                <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                                  <tr>
                                    <th className="py-2 px-3 w-24">Date</th>
                                    <th className="py-2 px-3 w-28">Ref / Inv #</th>
                                    <th className="py-2 px-3">Description</th>
                                    <th className="py-2 px-3 w-40">Project</th>
                                    <th className="py-2 px-3 w-28 text-right">Amount</th>
                                    <th className="py-2 px-3 w-32 text-center">Zoho Ref</th>
                                    <th className="py-2 px-3 w-20 text-center">Doc</th>
                                    {isAdmin && <th className="py-2 px-3 w-20 text-center">Unlock</th>}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {file.expenses.map((exp) => {
                                    const hasReceipt = Boolean(exp.receipt_url || exp.receipt_file_name);
                                    const receiptUrl = exp.receipt_url || (exp.receipt_file_name ? `/uploads/${exp.receipt_file_name}` : null);
                                    const receiptName = exp.receipt_file_name || 'Receipt Document';

                                    return (
                                      <tr key={exp.id} className="hover:bg-slate-50/60">
                                        <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{exp.expense_date}</td>
                                        <td className="py-2 px-3 font-mono text-[10px] text-slate-700">{exp.invoice_number || '—'}</td>
                                        <td className="py-2 px-3 font-semibold text-slate-900">{exp.description}</td>
                                        <td className="py-2 px-3 text-slate-600">{exp.project_name || 'General'}</td>
                                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                          {fmt(exp.amount)}
                                        </td>
                                        <td className="py-2 px-3 text-center whitespace-nowrap">
                                          <span
                                            className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono"
                                            title={`Zoho Expense ID: ${exp.zoho_journal_id || 'N/A'}`}
                                          >
                                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                            <span>
                                              {exp.zoho_journal_number && exp.zoho_journal_number !== 'N/A'
                                                ? `#${exp.zoho_journal_number}`
                                                : exp.zoho_journal_id
                                                ? `...${String(exp.zoho_journal_id).slice(-6)}`
                                                : 'Synced'}
                                            </span>
                                          </span>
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
                                        {isAdmin && (
                                          <td className="py-2 px-3 text-center">
                                            <button
                                              type="button"
                                              onClick={() => onRequestRecall && onRequestRecall(exp)}
                                              className="p-1 rounded text-slate-400 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                                              title="Unlock back to Workspace for editing"
                                            >
                                              <RotateCcw className="w-3.5 h-3.5" />
                                            </button>
                                          </td>
                                        )}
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
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inline PDF Viewer Modal */}
      {pdfPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-4xl h-[88vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-slide-up">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2.5 min-w-0">
                <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                <span className="font-mono font-bold text-xs truncate">{pdfPreview.title}</span>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadFile(pdfPreview.file, 'pdf')}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center space-x-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    window.URL.revokeObjectURL(pdfPreview.url);
                    setPdfPreview(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100">
              <iframe
                src={pdfPreview.url}
                title={pdfPreview.title}
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
