import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Download,
  Lock,
  RefreshCw,
  ArrowRight,
  FileSpreadsheet,
  ShieldCheck
} from 'lucide-react';
import { api } from '../utils/api';
import { formatOMR } from '../utils/currency';

export default function ExportSyncModal({
  isOpen,
  expenses = [],
  employees = [],
  zohoStatus = null,
  defaultFormat = 'pdf',
  defaultReportId = null,
  onClose,
  onComplete
}) {
  const [phase, setPhase] = useState('review'); // 'review' | 'syncing' | 'result'
  const [selectedFormat, setSelectedFormat] = useState(defaultFormat || 'pdf');
  const [syncResult, setSyncResult] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPhase('review');
      setSelectedFormat(defaultFormat || 'pdf');
      setSyncResult(null);
      setErrorMessage('');
      setIsDownloading(false);
    }
  }, [isOpen, defaultFormat, expenses]);

  // Pre-flight analysis of selected expenses
  const analysis = useMemo(() => {
    const empMap = new Map((employees || []).map(e => [e.id, e]));
    let totalAmount = 0;
    let newToZoho = 0;
    let updateInZoho = 0;
    let alreadyInZoho = 0;
    const missingAccountEmployees = new Set();

    (expenses || []).forEach(exp => {
      totalAmount += parseFloat(exp.amount || 0);
      if (exp.zoho_journal_id && exp.sync_status === 'synced') {
        alreadyInZoho++;
      } else if (exp.zoho_journal_id && exp.sync_status !== 'synced') {
        updateInZoho++;
      } else {
        newToZoho++;
      }

      const emp = empMap.get(exp.employee_id);
      if (emp && !emp.petty_cash_account_id) {
        missingAccountEmployees.add(emp.name || exp.employee_name || exp.employee_id);
      }
    });

    return {
      totalAmount,
      newToZoho,
      updateInZoho,
      alreadyInZoho,
      missingAccountEmployees: Array.from(missingAccountEmployees)
    };
  }, [expenses, employees]);

  if (!isOpen) return null;

  const isMockMode = Boolean(zohoStatus?.config?.mock_mode);

  const runExportAndSync = async (targetIds) => {
    setPhase('syncing');
    setErrorMessage('');
    try {
      const result = await api.exportAndSyncExpenses(targetIds, defaultReportId);
      if (result.error && result.exported_count === undefined) {
        throw new Error(result.error);
      }

      setSyncResult(result);
      setPhase('result');

      if (onComplete) {
        await onComplete(result);
      }

      // Auto-download requested file format for successfully exported items
      if (result.exported_expenses && result.exported_expenses.length > 0 && selectedFormat !== 'sync_only') {
        setIsDownloading(true);
        try {
          const filters = {
            report_id: result.report_id,
            mark_exported: 'false',
            is_reprint: 'false'
          };
          if (selectedFormat === 'pdf') {
            await api.downloadPdfReport(filters, result.exported_expenses);
          } else if (selectedFormat === 'csv') {
            await api.downloadCsvReport(filters, result.exported_expenses);
          }
        } catch (dlErr) {
          setErrorMessage(`Synced to Zoho Books, but download failed: ${dlErr.message}`);
        } finally {
          setIsDownloading(false);
        }
      }
    } catch (err) {
      setErrorMessage(err.message || 'Export & Zoho Books sync failed.');
      setPhase('review');
    }
  };

  const handleConfirm = () => {
    const ids = expenses.map(e => e.id).filter(Boolean);
    if (ids.length === 0) return;
    runExportAndSync(ids);
  };

  const handleRetryFailed = () => {
    if (!syncResult?.failed?.length) return;
    const failedIds = syncResult.failed.map(f => f.id).filter(Boolean);
    runExportAndSync(failedIds);
  };

  const handleManualDownload = async (format) => {
    if (!syncResult?.exported_expenses?.length) return;
    setIsDownloading(true);
    setErrorMessage('');
    try {
      const filters = {
        report_id: syncResult.report_id,
        mark_exported: 'false',
        is_reprint: 'false'
      };
      if (format === 'pdf') {
        await api.downloadPdfReport(filters, syncResult.exported_expenses);
      } else {
        await api.downloadCsvReport(filters, syncResult.exported_expenses);
      }
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-900 text-white">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center shadow-sm">
              <UploadCloud className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-sm font-bold tracking-tight">
                  Export Statement & Sync to Zoho Books
                </h2>
                {isMockMode && (
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/30">
                    Sandbox Mode
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Expenses sync to Zoho Books strictly at export time — zero premature entries
              </p>
            </div>
          </div>

          {phase !== 'syncing' && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start space-x-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* PHASE 1: REVIEW & CONFIRM */}
          {phase === 'review' && (
            <>
              {/* Summary Metric Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Selected</span>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                    {expenses.length} <span className="text-xs font-normal text-slate-500">logs</span>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Claim</span>
                  <div className="text-lg font-bold font-mono text-slate-900 mt-0.5">
                    {formatOMR(analysis.totalAmount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">New → Zoho</span>
                  <div className="text-lg font-bold font-mono text-blue-900 mt-0.5">
                    {analysis.newToZoho}
                    {analysis.updateInZoho > 0 && (
                      <span className="text-xs font-normal text-blue-600 ml-1">(+{analysis.updateInZoho} upd)</span>
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Already Synced</span>
                  <div className="text-lg font-bold font-mono text-emerald-900 mt-0.5">
                    {analysis.alreadyInZoho}
                  </div>
                </div>
              </div>

              {/* Pre-flight missing account warning */}
              {analysis.missingAccountEmployees.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start space-x-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Missing Zoho Petty Cash Account</p>
                    <p className="mt-0.5 text-amber-800">
                      The following staff member(s) have no linked Zoho Books Petty Cash account:{' '}
                      <strong>{analysis.missingAccountEmployees.join(', ')}</strong>. Link their account in Staff Accounts before exporting.
                    </p>
                  </div>
                </div>
              )}

              {/* Export Output Format Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Export Action
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedFormat('pdf')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      selectedFormat === 'pdf'
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600/30'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <Printer className={`w-4 h-4 ${selectedFormat === 'pdf' ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span className="text-xs font-bold text-slate-900">Sync & PDF</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Sync to Zoho & download official PDF statement
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedFormat('csv')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      selectedFormat === 'csv'
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600/30'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <Download className={`w-4 h-4 ${selectedFormat === 'csv' ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span className="text-xs font-bold text-slate-900">Sync & CSV</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Sync to Zoho & download Excel/CSV ledger
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedFormat('sync_only')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      selectedFormat === 'sync_only'
                        ? 'border-blue-600 bg-blue-50/60 ring-1 ring-blue-600/30'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <Lock className={`w-4 h-4 ${selectedFormat === 'sync_only' ? 'text-blue-600' : 'text-slate-500'}`} />
                      <span className="text-xs font-bold text-slate-900">Sync & Archive</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Sync to Zoho & archive without file download
                    </p>
                  </button>
                </div>
              </div>

              {/* Preview Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Expenses Included in Export Batch
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Failed items stay as editable drafts
                  </span>
                </div>
                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500 sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Date</th>
                        <th className="py-2 px-3">Description</th>
                        <th className="py-2 px-3">Zoho Action</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {expenses.map(exp => {
                        const isAlready = exp.zoho_journal_id && exp.sync_status === 'synced';
                        const isUpdate = exp.zoho_journal_id && exp.sync_status !== 'synced';
                        return (
                          <tr key={exp.id} className="hover:bg-slate-50/60">
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              {exp.expense_date}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900 line-clamp-1">{exp.description}</div>
                              <div className="text-[10px] text-slate-500">
                                {exp.employee_name} {exp.project_name ? `• ${exp.project_name}` : ''}
                              </div>
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {isAlready ? (
                                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Already in Zoho</span>
                                </span>
                              ) : isUpdate ? (
                                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Update in Zoho</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                  <ArrowRight className="w-3 h-3" />
                                  <span>Create in Zoho</span>
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              {formatOMR(exp.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* PHASE 2: SYNCING IN PROGRESS */}
          {phase === 'syncing' && (
            <div className="py-10 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto">
                <RefreshCw className="w-7 h-7 text-blue-600 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Syncing {expenses.length} Expense{expenses.length === 1 ? '' : 's'} to Zoho Books...
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Posting verified entries to Zoho Books, capturing live voucher numbers, refreshing petty cash balances, and locking your statement. Please do not close this window.
                </p>
              </div>
            </div>
          )}

          {/* PHASE 3: RESULT SUMMARY */}
          {phase === 'result' && syncResult && (
            <div className="space-y-4">
              {/* Outcome Hero */}
              <div
                className={`p-4 rounded-xl border flex items-start space-x-3 ${
                  syncResult.failed_count === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : syncResult.exported_count > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-rose-50 border-rose-200 text-rose-950'
                }`}
              >
                {syncResult.failed_count === 0 ? (
                  <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-bold">
                    {syncResult.failed_count === 0
                      ? `All ${syncResult.exported_count} Expense(s) Synced to Zoho Books & Exported!`
                      : syncResult.exported_count > 0
                      ? `Partial Sync: ${syncResult.exported_count} Exported, ${syncResult.failed_count} Failed`
                      : `Zoho Books Sync Failed (${syncResult.failed_count} Expense(s))`}
                  </h3>
                  <p className="text-xs mt-1 opacity-90">
                    Statement Ref: <span className="font-mono font-bold">{syncResult.report_id}</span>
                    {' · '}Created in Zoho: <strong>{syncResult.synced_count}</strong>
                    {syncResult.updated_count > 0 && <> · Updated: <strong>{syncResult.updated_count}</strong></>}
                    {syncResult.already_synced_count > 0 && <> · Already Synced: <strong>{syncResult.already_synced_count}</strong></>}
                  </p>
                </div>
              </div>

              {/* Failed Items Breakdown */}
              {syncResult.failed && syncResult.failed.length > 0 && (
                <div className="border border-rose-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
                    <span className="text-xs font-bold text-rose-900">
                      Failed Items (Kept as Editable Drafts — NOT Locked)
                    </span>
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Retry Failed ({syncResult.failed.length})</span>
                    </button>
                  </div>
                  <div className="divide-y divide-rose-100 max-h-44 overflow-y-auto bg-white">
                    {syncResult.failed.map(item => (
                      <div key={item.id} className="p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{item.description}</span>
                          <span className="font-mono font-bold text-slate-900">{formatOMR(item.amount)}</span>
                        </div>
                        <p className="text-rose-700 text-[11px] mt-0.5 font-medium">{item.error}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Succeeded Items Breakdown */}
              {syncResult.exported_expenses && syncResult.exported_expenses.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      Synced & Archived Vouchers ({syncResult.exported_expenses.length})
                    </span>
                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() => handleManualDownload('pdf')}
                        disabled={isDownloading}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                      >
                        <Printer className="w-3 h-3" />
                        <span>Download PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleManualDownload('csv')}
                        disabled={isDownloading}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-semibold flex items-center space-x-1 transition cursor-pointer disabled:opacity-50"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        <span>Download CSV</span>
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto bg-white">
                    {syncResult.exported_expenses.map(item => (
                      <div key={item.id} className="px-3.5 py-2 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{item.description}</div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            Zoho ID: {item.zoho_journal_id}
                            {item.zoho_journal_number && item.zoho_journal_number !== 'N/A'
                              ? ` • #${item.zoho_journal_number}`
                              : ''}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-emerald-800 shrink-0">
                          {formatOMR(item.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {phase !== 'syncing' && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
            {phase === 'review' ? (
              <>
                <span className="text-[11px] text-slate-500">
                  Synced expenses move to Exported Archive & lock for audit compliance.
                </span>
                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    className="px-5 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm flex items-center space-x-2 transition cursor-pointer"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>
                      {selectedFormat === 'pdf'
                        ? 'Sync to Zoho & Export PDF'
                        : selectedFormat === 'csv'
                        ? 'Sync to Zoho & Export CSV'
                        : 'Sync to Zoho & Archive'}
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="text-[11px] text-slate-500">
                  Balances and reports have been updated automatically.
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition cursor-pointer"
                >
                  Done
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
