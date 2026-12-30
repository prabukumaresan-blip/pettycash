import React from 'react';
import {
  AlertTriangle,
  Paperclip,
  Edit2,
  Trash2
} from 'lucide-react';
import { formatCurrency } from '../utils/currency';

export default function ExpenseCard({
  expense,
  currencyCode = 'OMR',
  currencyDecimals = 3,
  onEdit,
  onDelete,
  isSelected,
  onToggleSelect,
  onViewReceipt
}) {
  const isFailed = expense?.sync_status === 'failed';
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
        <div className="flex items-start space-x-3 min-w-0 flex-1">
          {onToggleSelect && (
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
            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1 text-[11px] text-slate-500">
              <span className="font-mono font-medium text-slate-600">{expense.expense_date}</span>
              {expense.invoice_number && (
                <span className="font-mono text-[10px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                  #{expense.invoice_number}
                </span>
              )}
              {hasReceipt && (
                <button
                  type="button"
                  onClick={() => onViewReceipt && onViewReceipt(receiptUrl, receiptName)}
                  className="inline-flex items-center space-x-0.5 text-blue-600 font-semibold cursor-pointer"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>Receipt</span>
                </button>
              )}
            </div>

            <h4 className="text-xs font-semibold text-slate-900 mt-1 leading-snug">
              {expense.description}
            </h4>

            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
              {expense.project_name || 'General Operations'}
              {expense.employee_name ? ` • ${expense.employee_name}` : ''}
            </div>

            {isFailed && expense.sync_error && (
              <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-2 py-1 mt-1.5 font-medium flex items-center space-x-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>{expense.sync_error}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end justify-between shrink-0 pl-2">
          <span className="text-sm font-bold font-mono text-slate-900 tracking-tight">
            {formatCurrency(expense.amount, currencyCode, currencyDecimals)}
          </span>

          <div className="flex items-center space-x-1 mt-2">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(expense)}
                className="p-1.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="Edit"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(expense)}
                className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                title="Delete"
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
