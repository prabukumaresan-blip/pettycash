import React from 'react';
import {
  Users,
  UserPlus,
  Edit2,
  Trash2,
  BookOpen,
  Briefcase,
  Sparkles,
  KeyRound,
  Mail,
  Hash,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCw,
  CloudOff
} from 'lucide-react';
import { formatCurrency, getSettlementStatus, resolveCompanyCurrency } from '../utils/currency';

export default function EmployeesView({
  employees = [],
  activeCompany = null,
  onOpenEmployeeModal,
  onDeleteEmployee,
  onRefresh
}) {
  const { code: currencyCode, decimals: currencyDecimals } = resolveCompanyCurrency(activeCompany);
  const fmt = (val, showCode = true, allowNegative = false) =>
    formatCurrency(val, currencyCode, currencyDecimals, showCode, allowNegative);
  const totalHeOwesCompany = employees.reduce((sum, e) => {
    const bal = parseFloat(e.available_balance ?? e.current_balance ?? 0);
    return sum + (bal > 0.0005 ? bal : 0);
  }, 0);

  const totalCompanyOwesHim = employees.reduce((sum, e) => {
    const bal = parseFloat(e.available_balance ?? e.current_balance ?? 0);
    return sum + (bal < -0.0005 ? Math.abs(bal) : 0);
  }, 0);

  const totalPendingLocalDrafts = employees.reduce(
    (sum, e) => sum + parseFloat(e.pending_export_total || 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Staff Accounts — {activeCompany?.name || 'Company'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1 max-w-xl">
            Manage employee profiles (1 company per user), Zoho Books petty cash sub-accounts, and Zoho vs local draft balances ({currencyCode}).
          </p>
        </div>

        <div className="flex items-center space-x-2">
          {onRefresh && (
            <button
              onClick={onRefresh}
              className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs border border-slate-200 flex items-center space-x-1.5 transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          )}

          <button
            onClick={() => onOpenEmployeeModal(null)}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs border border-slate-800 flex items-center space-x-1.5 transition cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Staff</span>
          </button>
        </div>
      </div>

      {/* Summary Matrix */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Staff</span>
            <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{employees.length}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Active profiles</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center border border-slate-200">
            <Users className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Staff Owes Co. (Dr)</span>
            <div className="text-xl font-bold text-emerald-800 mt-1 font-mono">{fmt(totalHeOwesCompany)}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Net available debit</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
            <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Co. Owes Staff (Cr)</span>
            <div className="text-xl font-bold text-amber-800 mt-1 font-mono">{fmt(totalCompanyOwesHim)}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Reimbursement due</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center border border-amber-200">
            <ArrowDownLeft className="w-4 h-4 stroke-[2.5]" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Local Unsynced</span>
            <div className="text-xl font-bold text-slate-900 mt-1 font-mono">{fmt(totalPendingLocalDrafts)}</div>
            <div className="text-[11px] text-amber-700 mt-0.5">Pending export to Zoho</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200">
            <CloudOff className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Staff Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {employees.map((emp) => {
          const availableBal = parseFloat(emp.available_balance ?? emp.current_balance ?? 0);
          const zohoBal = parseFloat(emp.zoho_balance ?? availableBal);
          const pendingLocal = parseFloat(emp.pending_export_total || 0);
          const pendingLocalCount = emp.pending_export_count || 0;
          const isAdmin = emp.role === 'admin' || Boolean(emp.is_super_admin);
          const settlement = getSettlementStatus(availableBal, emp.name || 'Staff', currencyCode, currencyDecimals);

          return (
            <div
              key={emp.id}
              className={`bg-white rounded-xl p-5 border border-slate-200 shadow-2xs hover:border-slate-300 transition flex flex-col justify-between ${
                emp.is_active === false ? 'opacity-60' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    <div
                      className={`w-9 h-9 rounded-lg font-bold text-xs flex items-center justify-center text-white ${
                        isAdmin ? 'bg-slate-900' : 'bg-slate-700'
                      }`}
                    >
                      {(emp.name || 'U')
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((n) => n[0].toUpperCase())
                        .join('')}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-1.5 flex-wrap gap-y-1">
                        <span>{emp.name}</span>
                        <span className="text-[9px] uppercase px-1.5 py-0.5 rounded font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {isAdmin ? 'Admin' : 'Staff'}
                        </span>
                        {emp.is_active === false && (
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            Inactive
                          </span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono flex items-center space-x-1 mt-0.5">
                        <Mail className="w-3 h-3 text-slate-400" />
                        <span>{emp.email}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => onOpenEmployeeModal(emp)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
                      title="Edit Staff Account"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onDeleteEmployee(emp.id, emp.is_active === false)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                      title={emp.is_active === false ? 'Permanently Delete' : 'Deactivate'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Code Badge */}
                <div className="mt-3 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-1.5 text-slate-600">
                    <Hash className="w-3.5 h-3.5 text-slate-400" />
                    <span className="font-mono font-semibold text-slate-900">{emp.employee_code}</span>
                  </div>
                  <div className="flex items-center space-x-1 text-[11px] text-slate-600">
                    <KeyRound className="w-3 h-3 text-slate-400" />
                    <span>{emp.is_active === false ? 'Deactivated' : 'Active'}</span>
                  </div>
                </div>

                {/* Transparent Balance Breakdown Card */}
                <div
                  className={`mt-3 p-3.5 rounded-xl border ${
                    settlement.isEmployeeOwing
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : settlement.isCompanyOwing
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium text-[11px]">Available Balance:</span>
                    <div className="flex items-center space-x-1.5">
                      <span className="font-bold text-sm text-slate-900 font-mono">{settlement.formattedAmount}</span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.2 rounded font-mono uppercase ${
                          settlement.isEmployeeOwing
                            ? 'bg-emerald-100 text-emerald-800'
                            : settlement.isCompanyOwing
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {settlement.accountingSideShort}
                      </span>
                    </div>
                  </div>

                  {/* Zoho vs Local Drafts Split */}
                  <div className="mt-2 pt-2 border-t border-slate-200/70 space-y-1 text-[11px]">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Zoho Ledger Balance:</span>
                      <span className="font-mono font-semibold text-slate-800">{fmt(zohoBal, true, true)}</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Local Unsynced ({pendingLocalCount}):</span>
                      <span className="font-mono font-semibold text-amber-700">
                        {pendingLocal > 0 ? `-${fmt(pendingLocal)}` : fmt(0)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Zoho Mapping */}
                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 flex items-center space-x-1 shrink-0">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                      <span>Zoho Account:</span>
                    </span>
                    {emp.petty_cash_account_id ? (
                      <button
                        onClick={() => onOpenEmployeeModal(emp)}
                        className="font-semibold text-slate-800 text-[11px] truncate max-w-[180px] hover:text-blue-600 hover:underline text-right cursor-pointer"
                      >
                        {emp.petty_cash_account_name || emp.petty_cash_account_id}
                      </button>
                    ) : (
                      <button
                        onClick={() => onOpenEmployeeModal(emp)}
                        className="text-[11px] font-bold text-blue-600 hover:underline flex items-center space-x-0.5 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Link Account</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-slate-500">
                    <span className="flex items-center space-x-1 shrink-0">
                      <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                      <span>Default Project:</span>
                    </span>
                    <span className="font-medium text-slate-700 text-[11px] truncate max-w-[180px] text-right">
                      {emp.default_project_name || 'General Operations'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  onClick={() => onOpenEmployeeModal(emp)}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs border border-slate-200 flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Manage Account</span>
                </button>
                <button
                  onClick={() => onDeleteEmployee(emp.id, emp.is_active === false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
