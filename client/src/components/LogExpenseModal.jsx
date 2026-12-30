import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Calendar,
  DollarSign,
  Tag,
  Briefcase,
  FileText,
  AlertCircle,
  Hash,
  User,
  Paperclip,
  Camera,
  CloudOff,
  Lock
} from 'lucide-react';
import { formatCurrency, resolveCompanyCurrency } from '../utils/currency';
import { api } from '../utils/api';

export default function LogExpenseModal({
  isOpen,
  onClose,
  currentEmployee,
  currentUser = null,
  activeCompany = null,
  employees = [],
  categories = [],
  projects = [],
  onExpenseSaved,
  editExpense = null
}) {
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(
    editExpense?.employee_id || currentEmployee?.id || currentUser?.id || ''
  );
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().split('T')[0]);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [existingReceiptName, setExistingReceiptName] = useState('');
  const [zohoProjects, setZohoProjects] = useState(projects || []);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const fileInputRef = useRef(null);

  const isAdmin = currentUser?.role === 'admin' || Boolean(currentUser?.is_super_admin) || currentEmployee?.role === 'admin';
  const activeEmployee =
    employees.find((e) => e.id === selectedEmployeeId) || currentEmployee || currentUser;
  const { code: currencyCode, decimals: currencyDecimals } = resolveCompanyCurrency(activeCompany);
  const fmt = (val, showCode = true, allowNegative = false) =>
    formatCurrency(val, currencyCode, currencyDecimals, showCode, allowNegative);

  // Fixed non-editable default expense account: active company's "Other Expenses"
  const defaultCategory =
    categories.find((c) => c.account_name && c.account_name.toLowerCase().trim() === 'other expenses') ||
    categories.find((c) => c.account_name && c.account_name.toLowerCase().includes('other expense')) || {
      account_id: activeCompany?.zoho_default_expense_account_id || '',
      account_name: activeCompany?.zoho_default_expense_account_name || 'Other Expenses'
    };

  useEffect(() => {
    if (projects && projects.length > 0) {
      setZohoProjects(projects);
    } else if (isOpen) {
      api.getZohoProjects()
        .then((res) => {
          if (res.success && res.projects) setZohoProjects(res.projects);
        })
        .catch(() => {});
    }
  }, [projects, isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    if (editExpense) {
      if (editExpense.employee_id) setSelectedEmployeeId(editExpense.employee_id);
      setAmount(editExpense.amount ? String(editExpense.amount) : '');
      setExpenseDate(editExpense.expense_date || new Date().toISOString().split('T')[0]);
      setInvoiceNumber(editExpense.invoice_number || '');
      setDescription(editExpense.description || '');
      setProjectId(editExpense.project_id ? String(editExpense.project_id) : '');
      setProjectSearch('');
      setReceiptFile(null);
      setExistingReceiptName(editExpense.receipt_file_name || '');
    } else {
      const defaultEmpId = currentEmployee?.id || currentUser?.id || (employees.length > 0 ? employees[0].id : '');
      setSelectedEmployeeId(defaultEmpId);
      setAmount('');
      setExpenseDate(new Date().toISOString().split('T')[0]);
      setInvoiceNumber('');
      setDescription('');
      const matchedEmp = employees.find((e) => e.id === defaultEmpId) || currentEmployee;
      setProjectId(matchedEmp?.default_project_id ? String(matchedEmp.default_project_id) : '');
      setProjectSearch('');
      setReceiptFile(null);
      setExistingReceiptName('');
    }
    setErrorMessage('');
  }, [isOpen, editExpense?.id]);

  const handleAmountChange = (e) => {
    const val = e.target.value;
    const regex = currencyDecimals > 0
      ? new RegExp(`^\\d*\\.?\\d{0,${currencyDecimals}}$`)
      : /^\d*$/;
    if (val === '' || regex.test(val)) {
      setAmount(val);
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a valid expense amount greater than 0');
      return;
    }

    if (!description.trim()) {
      setErrorMessage('Please enter an expense description or business purpose');
      return;
    }

    const employeeId = activeEmployee?.id;
    if (!employeeId) {
      setErrorMessage('Employee account not identified. Please try logging in again.');
      return;
    }

    setIsSubmitting(true);

    try {
      const selectedProj = zohoProjects.find((p) => String(p.project_id) === String(projectId));
      const paidThroughAccId = activeEmployee?.petty_cash_account_id || '';
      const paidThroughAccName =
        activeEmployee?.petty_cash_account_name || `Petty Cash - ${activeEmployee?.name}`;

      const resolvedProjectName = projectId
        ? (selectedProj?.project_name || (editExpense && String(editExpense.project_id) === String(projectId) ? (editExpense.project_name || '') : ''))
        : '';

      const fields = {
        employee_id: employeeId,
        employee_name: activeEmployee?.name || '',
        expense_date: expenseDate,
        amount: parsedAmount,
        category_id: defaultCategory.account_id,
        category_name: 'Other Expenses',
        paid_through_account_id: paidThroughAccId,
        paid_through_account_name: paidThroughAccName,
        description: description.trim(),
        invoice_number: invoiceNumber.trim(),
        added_to_report: editExpense ? Boolean(editExpense.added_to_report) : false,
        project_id: projectId || '',
        project_name: resolvedProjectName,
        customer_id: projectId ? (selectedProj?.customer_id || '') : '',
        customer_name: projectId ? (selectedProj?.customer_name || '') : ''
      };

      // Use JSON for clean, fast updates when no file is attached; FormData when uploading a receipt file
      let payload;
      if (receiptFile || !editExpense) {
        const formData = new FormData();
        Object.entries(fields).forEach(([k, v]) => formData.append(k, String(v)));
        if (receiptFile) formData.append('receipt', receiptFile);
        payload = formData;
      } else {
        payload = fields;
      }

      await onExpenseSaved(payload, editExpense ? editExpense.id : null);
      onClose();
    } catch (err) {
      setErrorMessage(err.message || 'Failed to save draft expense');
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentBal = parseFloat(activeEmployee?.available_balance ?? activeEmployee?.current_balance ?? 0);
  const enteredAmt = parseFloat(amount || 0);
  const delta = editExpense ? enteredAmt - parseFloat(editExpense.amount || 0) : enteredAmt;
  const remainingBal = currentBal - delta;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 tracking-tight">
                {editExpense ? 'Edit Local Draft Expense' : 'Log Petty Cash Expense'}
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                Account: {activeEmployee?.name || 'Staff'}{' '}
                {activeEmployee?.petty_cash_account_name ? `(${activeEmployee.petty_cash_account_name})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {errorMessage && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Employee Selector (Admin Only) */}
          {isAdmin && employees && employees.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <User className="w-3.5 h-3.5 text-slate-400" />
                <span>Staff Account *</span>
              </label>
              <select
                value={selectedEmployeeId || ''}
                onChange={(e) => {
                  const newId = e.target.value;
                  setSelectedEmployeeId(newId);
                  const emp = employees.find((x) => x.id === newId);
                  if (emp?.default_project_id) setProjectId(emp.default_project_id);
                }}
                disabled={Boolean(editExpense)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employee_code}) • Available: {fmt(emp.available_balance ?? emp.current_balance ?? 0, true, true)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Amount Input Card */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Expense Amount ({currencyCode}) *
              </label>
              <span className="text-[11px] text-slate-400 font-medium">
                {currencyDecimals}-decimal precision
              </span>
            </div>

            <div className="flex items-baseline space-x-2">
              <span className="text-2xl font-bold text-slate-400 font-mono">{currencyCode}</span>
              <input
                id="expense-amount-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                required
                value={amount}
                onChange={handleAmountChange}
                placeholder={(0).toFixed(currencyDecimals)}
                className="w-full text-2xl sm:text-3xl font-bold bg-transparent text-slate-900 focus:outline-none placeholder-slate-300 font-mono"
                autoFocus
              />
            </div>

            <div className="flex items-center space-x-1.5 mt-3 pt-2.5 border-t border-slate-200/80 flex-wrap gap-y-1">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mr-1">Quick:</span>
              {[5, 10, 20, 50].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset.toFixed(currencyDecimals))}
                  className="px-2.5 py-1 rounded-md bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200 shadow-2xs transition cursor-pointer"
                >
                  {preset} {currencyCode}
                </button>
              ))}
            </div>

            <div className="mt-2.5 pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs text-slate-600">
              <span>Available Balance Preview:</span>
              <span className="font-mono font-bold text-slate-900">
                {fmt(currentBal, true, true)} → {fmt(remainingBal, true, true)}
              </span>
            </div>
          </div>

          {/* Date & Invoice Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Date of Expense *</span>
              </label>
              <input
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Hash className="w-3.5 h-3.5 text-slate-400" />
                <span>Invoice / Bill Reference</span>
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-1048 or Bill #830"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>Description / Business Purpose *</span>
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Fuel for delivery van / hardware fittings"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          {/* Project & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Project */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                <span>Zoho Books Project</span>
              </label>
              <input
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Filter projects..."
                className="w-full mb-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white"
              />
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs font-medium focus:ring-1 focus:ring-blue-500 focus:border-blue-500 truncate"
              >
                <option value="">None / General Company Overheads</option>
                {editExpense?.project_id &&
                  !zohoProjects.some((p) => String(p.project_id) === String(editExpense.project_id)) && (
                    <option value={String(editExpense.project_id)}>
                      {editExpense.project_name || editExpense.project_id} (Current)
                    </option>
                  )}
                {zohoProjects
                  .filter((p) => {
                    if (String(p.status || 'active').toLowerCase() !== 'active') return false;
                    if (!projectSearch.trim()) return true;
                    const q = projectSearch.toLowerCase();
                    return (
                      String(p.project_id) === String(projectId) ||
                      (p.project_name && p.project_name.toLowerCase().includes(q)) ||
                      (p.project_code && p.project_code.toLowerCase().includes(q)) ||
                      (p.customer_name && p.customer_name.toLowerCase().includes(q))
                    );
                  })
                  .map((p) => (
                    <option key={p.project_id} value={String(p.project_id)}>
                      {p.project_name} {p.project_code ? `(${p.project_code})` : ''}
                    </option>
                  ))}
              </select>
            </div>

            {/* Expense Account (Locked to Other Expenses) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Tag className="w-3.5 h-3.5 text-slate-400" />
                <span>Expense Account</span>
              </label>
              <div className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-between select-none cursor-not-allowed">
                <span>Other Expenses</span>
                <span className="inline-flex items-center space-x-1 text-[10px] text-slate-500 font-mono">
                  <Lock className="w-3 h-3 text-slate-400" />
                  <span>Default</span>
                </span>
              </div>
            </div>
          </div>

          {/* Optional Receipt Attachment */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
              <Paperclip className="w-3.5 h-3.5 text-slate-400" />
              <span>Receipt Photo / PDF (Optional)</span>
            </label>
            <div className="flex items-center space-x-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf"
                capture="environment"
                onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center space-x-2 transition cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-slate-500" />
                <span>{receiptFile ? 'Change Attachment' : 'Attach / Snap Receipt'}</span>
              </button>
              {(receiptFile || existingReceiptName) && (
                <div className="flex items-center space-x-1.5 text-xs text-slate-600 bg-slate-100 px-2.5 py-1.5 rounded-lg border border-slate-200 min-w-0">
                  <span className="truncate max-w-[200px] font-mono text-[11px]">
                    {receiptFile ? receiptFile.name : existingReceiptName}
                  </span>
                  {receiptFile && (
                    <button
                      type="button"
                      onClick={() => setReceiptFile(null)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Export-Gated Policy Reassurance Strip */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 flex items-center space-x-2.5 text-xs text-slate-600">
            <CloudOff className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              {editExpense?.zoho_journal_id
                ? 'Edits are saved locally first and will update Zoho Books only when you re-export.'
                : 'Saved locally as a draft. It will NOT be sent to Zoho Books until you export it.'}
            </span>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs border border-slate-800 shadow-xs flex items-center space-x-2 transition disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  <span>Saving Draft...</span>
                </>
              ) : (
                <span>{editExpense ? 'Save Draft Changes' : 'Save Local Draft'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
