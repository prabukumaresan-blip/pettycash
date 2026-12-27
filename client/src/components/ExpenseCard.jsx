import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Lock,
  Paperclip,
  Edit2,
  Trash2,
  CloudOff,
  RefreshCw,
  UploadCloud
} from 'lucide-react';
import { formatOMR } from '../utils/currency';

export default function ExpenseCard({
  expense,
  onEdit,
  onDelete,
  onQuickExport,
  isSelected,
  onToggleSelect,
  onViewReceipt
}) {
  const isExported = Boolean(expense?.is_exported);
  const isSynced = expense?.sync_status === 'synced' && Boolean(expense?.zoho_journal_id);
  const isFailed = expense?.sync_status === 'failed';
  const isModifiedRecalled = !isExported && Boolean(expense?.zoho_journal_id) && expense?.sync_status !== 'synced';
  const hasReceipt = Boolean(expense?.receipt_url || expense?.receipt_file_name);

  const receiptUrl = expense?.receipt_url || (expense?.receipt_file_name ? `/uploads/${expense.receipt_file_name}` : null);
  const receiptName = expense?.receipt_file_name || 'Receipt Document';

  return (
    <div
      className={`bg-white rounded-xl p-3.5 border transition-all ${
        isSelected
          ? 'border-blue-600 bg-blue-50/20 shadow-xs ring-1 ring-blue-600/20'
          : isFailed
          ? 'border-rose-200 bg-rose-50/20'
          : 'border-slate-200/90 hover:border-slate-300 shadow-2xs'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        {/* Left: Checkbox & Details */}
        <div className="flex items-start space-x-3 min-w-0 flex-1">
          {onToggleSelect && !isExported && (
            <div className="pt-0.5 shrink-0">
              <input
                type="checkbox"
                checked={Boolean(isSelected)}
                onChange={() => onToggleSelect(expense.id)}
                className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                aria-label={`Select expense ${expense.description}`}
              />
            </div>
          )}

          <div className="min-w-0 flex-1">
            {/* Status Badges */}
            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1 text-xs">
              <span className="font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[11px] border border-slate-200">
                {expense.category_name || 'Other Expenses'}
              </span>

              {/* Stage Badge */}
              {isExported ? (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  <Lock className="w-3 h-3 text-emerald-600" />
                  <span>Exported</span>
                </span>
              ) : expense.added_to_report ? (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                  <CheckCircle2 className="w-3 h-3 text-blue-600" />
                  <span>Staged</span>
                </span>
              ) : (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                  <span>Draft</span>
                </span>
              )}

              {/* Zoho Sync Status Badge */}
              {isSynced ? (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>
                    {expense.zoho_journal_number && expense.zoho_journal_number !== 'N/A'
                      ? `Zoho #${expense.zoho_journal_number}`
                      : 'In Zoho'}
                  </span>
                </span>
              ) : isFailed ? (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-rose-800 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                  <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                  <span>Sync Failed</span>
                </span>
              ) : isModifiedRecalled ? (
                <span className="inline-flex items-center space-x-1 text-[11px] font-semibold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                  <RefreshCw className="w-3 h-3 text-indigo-600 shrink-0" />
                  <span>Modified</span>
                </span>
              ) : (
                <span className="inline-flex items-center space-x-1 text-[11px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  <CloudOff className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>Not in Zoho</span>
                </span>
              )}

              {expense.invoice_number && (
                <span className="font-mono text-[10px] text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                  Ref: {expense.invoice_number}
                </span>
              )}

              {hasReceipt && (
                <button
                  type="button"
                  onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                  className="inline-flex items-center space-x-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 px-2 py-0.5 rounded border border-slate-200 transition cursor-pointer"
                >
                  <Paperclip className="w-3 h-3 text-slate-500" />
                  <span className="truncate max-w-[100px] font-mono">{receiptName}</span>
                </button>
              )}
            </div>

            {/* Description */}
            <h4 className="text-xs font-semibold text-slate-900 mt-1.5 leading-snug">
              {expense.description}
            </h4>

            {/* Sync Error Banner */}
            {isFailed && expense.sync_error && (
              <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-1 mt-1.5 font-medium">
                {expense.sync_error}
              </p>
            )}

            {/* Meta Row */}
            <div className="flex items-center space-x-2 text-[11px] text-slate-500 mt-1 flex-wrap gap-y-0.5">
              <span className="font-mono">{expense.expense_date}</span>
              {expense.project_name && (
                <>
                  <span>•</span>
                  <span className="text-slate-600 font-medium truncate max-w-[180px]">{expense.project_name}</span>
                </>
              )}
              {expense.employee_name && (
                <>
                  <span>•</span>
                  <span>{expense.employee_name}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Amount & Actions */}
        <div className="flex flex-col items-end justify-between shrink-0 pl-2">
          <span className="text-sm font-bold font-mono text-slate-900 tracking-tight">
            {formatOMR(expense.amount)}
          </span>

          <div className="flex items-center space-x-1 mt-2">
            {!isExported && onQuickExport && (
              <button
                type="button"
                onClick={() => onQuickExport(expense)}
                className="px-2 py-1 rounded text-[10px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition flex items-center space-x-1 cursor-pointer"
                title="Export & Sync this expense to Zoho Books"
              >
                <UploadCloud className="w-3 h-3" />
                <span>Export</span>
              </button>
            )}
            {!isExported && onEdit && (
              <button
                type="button"
                onClick={() => onEdit(expense)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Edit Local Draft"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {!isExported && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(expense)}
                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                title="Delete Local Draft"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
