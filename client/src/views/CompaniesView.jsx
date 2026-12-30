import React, { useState } from 'react';
import {
  Building2,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Settings,
  Users,
  ArrowRight,
  Edit2,
  Trash2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';
import { formatCurrency } from '../utils/currency';

export default function CompaniesView({
  companies = [],
  activeCompany = null,
  onSelectCompany,
  onOpenCompanyModal,
  onDeleteCompany,
  onRefresh
}) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [brokenLogoIds, setBrokenLogoIds] = useState(new Set());

  const handleRefresh = async () => {
    if (!onRefresh) return;
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  const connectedCount = companies.filter((c) => c.zoho_is_connected).length;
  const totalStaff = companies.reduce((sum, c) => sum + (c.stats?.staff_count || 0), 0);
  const totalUnexported = companies.reduce((sum, c) => sum + (c.stats?.unexported_count || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Companies & Zoho Books Accounts
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 inline-flex items-center space-x-1">
              <ShieldCheck className="w-3 h-3" />
              <span>Super Admin</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Each company runs its own isolated Zoho Books account, Chart of Accounts, Projects, Staff, currency & PDF branding.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs border border-slate-200 flex items-center space-x-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCompanyModal(null)}
            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add Company</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Companies</span>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{companies.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Zoho Connected</span>
          <div className="text-xl font-bold font-mono text-emerald-700 mt-1">
            {connectedCount} / {companies.length}
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Staff</span>
          <div className="text-xl font-bold font-mono text-slate-900 mt-1">{totalStaff}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Unexported Drafts</span>
          <div className="text-xl font-bold font-mono text-amber-700 mt-1">{totalUnexported}</div>
        </div>
      </div>

      {/* Company Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {companies.map((comp) => {
          const isCurrent = activeCompany && activeCompany.id === comp.id;
          const isDefault = comp.id === 'comp-bright-flowers';
          const code = comp.code || 'CO';
          const currency = comp.currency_code || 'OMR';
          const decimals = Number.isInteger(comp.currency_decimals) ? comp.currency_decimals : 3;
          const stats = comp.stats || {};

          return (
            <div
              key={comp.id}
              className={`bg-white rounded-2xl p-5 border transition flex flex-col justify-between ${
                isCurrent
                  ? 'border-blue-600 ring-2 ring-blue-600/15 shadow-sm'
                  : 'border-slate-200 hover:border-slate-300 shadow-2xs'
              } ${comp.is_active === false ? 'opacity-65' : ''}`}
            >
              <div>
                {/* Top Row: Logo + Name + Actions */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                      {comp.logo_url && !brokenLogoIds.has(comp.id) ? (
                        <img
                          src={comp.logo_url}
                          alt={comp.name}
                          onError={() => setBrokenLogoIds((prev) => new Set(prev).add(comp.id))}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="font-mono font-bold text-xs text-slate-700">{code}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{comp.name}</h3>
                        {isCurrent && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-blue-600 text-white">
                            Active
                          </span>
                        )}
                        {comp.is_active === false && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                            Archived
                          </span>
                        )}
                      </div>
                      <div className="flex items-center space-x-1.5 mt-0.5 text-[11px] text-slate-500 font-mono">
                        <span>{code}</span>
                        <span>•</span>
                        <span className="font-semibold text-slate-700">{currency}</span>
                        <span>•</span>
                        <span>DC: .{comp.zoho_dc_region || 'com'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenCompanyModal(comp)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
                      title="Edit Company"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {!isDefault && onDeleteCompany && (
                      <button
                        type="button"
                        onClick={() => onDeleteCompany(comp)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                        title={comp.is_active === false ? 'Delete Company' : 'Deactivate Company'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Zoho Connection Pill */}
                <div className="mt-4">
                  {comp.zoho_mock_mode ? (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between">
                      <span className="font-semibold">Zoho Sandbox Mode</span>
                      <span className="font-mono text-[10px]">Simulated</span>
                    </div>
                  ) : comp.zoho_is_connected ? (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between">
                      <span className="inline-flex items-center space-x-1.5 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Zoho Books Connected</span>
                      </span>
                      <span className="font-mono text-[10px] text-emerald-700">
                        Org #{comp.zoho_organization_id || 'Auto'}
                      </span>
                    </div>
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-xs flex items-center justify-between">
                      <span className="inline-flex items-center space-x-1.5 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        <span>Zoho Not Connected</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectCompany(comp.id, 'settings')}
                        className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        Setup →
                      </button>
                    </div>
                  )}
                </div>

                {/* Company Telemetry */}
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/80">
                    <div className="text-[10px] font-semibold text-slate-500">Staff</div>
                    <div className="text-sm font-bold font-mono text-slate-900">{stats.staff_count || 0}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-amber-50/50 border border-amber-200/70">
                    <div className="text-[10px] font-semibold text-amber-800">Unexported</div>
                    <div className="text-sm font-bold font-mono text-amber-900">{stats.unexported_count || 0}</div>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-50/50 border border-emerald-200/70">
                    <div className="text-[10px] font-semibold text-emerald-800">Exported</div>
                    <div className="text-sm font-bold font-mono text-emerald-900">{stats.exported_count || 0}</div>
                  </div>
                </div>

                {stats.unexported_total > 0 && (
                  <div className="mt-2.5 text-[11px] text-slate-500 flex items-center justify-between px-1">
                    <span>Pending Export Total:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {formatCurrency(stats.unexported_total, currency, decimals)}
                    </span>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectCompany(comp.id, 'dashboard')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                    isCurrent
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                  }`}
                >
                  <span>{isCurrent ? 'Open Workspace' : 'Switch & Open'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onSelectCompany(comp.id, 'employees')}
                  className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition cursor-pointer"
                  title="Manage Staff Accounts for this company"
                >
                  <Users className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => onSelectCompany(comp.id, 'settings')}
                  className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition cursor-pointer"
                  title="Configure Zoho Books for this company"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
