import React, { useState, useEffect, useRef } from 'react';
import {
  WifiOff,
  Download,
  LogOut,
  RefreshCw,
  Building2,
  ChevronDown,
  Check,
  Plus
} from 'lucide-react';

export default function Navbar({
  currentUser,
  activeCompany,
  companies = [],
  onSwitchCompany,
  onLogout,
  zohoStatus,
  isOnline,
  offlineCount,
  activeTab,
  setActiveTab,
  onSyncNow,
  isSyncing
}) {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);
  const [brokenLogoIds, setBrokenLogoIds] = useState(new Set());
  const switcherRef = useRef(null);

  useEffect(() => {
    setBrokenLogoIds(new Set());
  }, [activeCompany?.logo_url, companies]);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) {
        setIsSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') setInstallPrompt(null);
  };

  const isSuperAdmin = Boolean(currentUser?.is_super_admin);
  const isAdmin = currentUser?.role === 'admin' || isSuperAdmin;
  const isMock = Boolean(zohoStatus?.config?.mock_mode);
  const isConnected = Boolean(zohoStatus?.config?.is_connected);

  const companyName = activeCompany?.name || 'Bright Flowers Trading LLC';
  const companyCode = activeCompany?.code || 'BFT';
  const companyCurrency = activeCompany?.currency_code || 'OMR';
  const companyLogo = activeCompany?.logo_url || (activeCompany?.id === 'comp-bright-flowers' || !activeCompany ? '/logo-192.png' : null);

  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  const activeCompaniesList = (companies || []).filter((c) => c.is_active !== false);

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 safe-top shadow-2xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Brand Identity + Super Admin Company Switcher */}
          <div className="flex items-center space-x-2.5 min-w-0 relative" ref={switcherRef}>
            <div
              className="flex items-center space-x-2.5 cursor-pointer select-none min-w-0"
              onClick={() => (isSuperAdmin ? setIsSwitcherOpen((o) => !o) : setActiveTab('dashboard'))}
            >
              <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 p-1 flex items-center justify-center shadow-2xs shrink-0 overflow-hidden">
                {companyLogo && !brokenLogoIds.has(activeCompany?.id || 'default') ? (
                  <img
                    src={companyLogo}
                    alt={companyName}
                    onError={() => setBrokenLogoIds((prev) => new Set(prev).add(activeCompany?.id || 'default'))}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="font-mono font-bold text-xs text-slate-800">{companyCode}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-1.5">
                  <span className="font-bold text-slate-900 text-sm tracking-tight truncate max-w-[165px] sm:max-w-[210px]">
                    {companyName}
                  </span>
                  <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                    {companyCurrency}
                  </span>
                  {isSuperAdmin && (
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                        isSwitcherOpen ? 'rotate-180' : ''
                      }`}
                    />
                  )}
                </div>
                <div className="flex items-center space-x-1.5 text-[10px] text-slate-500 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"></span>
                  <span className="truncate">
                    {isSuperAdmin
                      ? `Switch Company (${activeCompaniesList.length})`
                      : 'Petty Cash • Export-Gated Zoho Sync'}
                  </span>
                </div>
              </div>
            </div>

            {/* Super Admin Company Switcher Popover */}
            {isSuperAdmin && isSwitcherOpen && (
              <div className="absolute left-0 top-14 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-50 animate-slide-up">
                <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Switch Active Company
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {activeCompaniesList.length} active
                  </span>
                </div>

                <div className="max-h-64 overflow-y-auto py-1">
                  {activeCompaniesList.map((comp) => {
                    const isSelected = activeCompany?.id === comp.id;
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        onClick={() => {
                          setIsSwitcherOpen(false);
                          if (!isSelected && onSwitchCompany) {
                            onSwitchCompany(comp.id);
                          }
                        }}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between hover:bg-slate-50 transition cursor-pointer ${
                          isSelected ? 'bg-blue-50/70' : ''
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg border border-slate-200 bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                            {comp.logo_url && !brokenLogoIds.has(comp.id) ? (
                              <img
                                src={comp.logo_url}
                                alt={comp.name}
                                onError={() => setBrokenLogoIds((prev) => new Set(prev).add(comp.id))}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <span className="text-[10px] font-mono font-bold text-slate-700">{comp.code || 'CO'}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">{comp.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono flex items-center space-x-1">
                              <span>{comp.code}</span>
                              <span>•</span>
                              <span>{comp.currency_code || 'OMR'}</span>
                              <span>•</span>
                              <span className={comp.zoho_is_connected ? 'text-emerald-700 font-semibold' : 'text-amber-600'}>
                                {comp.zoho_mock_mode ? 'Sandbox' : comp.zoho_is_connected ? 'Zoho OK' : 'No Zoho'}
                              </span>
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1.5 mt-1 border-t border-slate-100 px-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSwitcherOpen(false);
                      setActiveTab('companies');
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-700 hover:bg-blue-50 flex items-center justify-center space-x-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Manage All Companies</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center space-x-1 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs shrink-0">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`px-3 py-1.5 rounded-md font-semibold transition cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'bg-white text-slate-900 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              Workspace
            </button>
            <button
              onClick={() => setActiveTab('reports')}
              className={`px-3 py-1.5 rounded-md font-semibold transition cursor-pointer ${
                activeTab === 'reports'
                  ? 'bg-white text-slate-900 shadow-2xs font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              Export Center
            </button>

            {isAdmin && (
              <>
                <button
                  onClick={() => setActiveTab('employees')}
                  className={`px-3 py-1.5 rounded-md font-semibold transition cursor-pointer ${
                    activeTab === 'employees'
                      ? 'bg-white text-slate-900 shadow-2xs font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  Staff
                </button>
                <button
                  onClick={() => setActiveTab('settings')}
                  className={`px-3 py-1.5 rounded-md font-semibold transition cursor-pointer ${
                    activeTab === 'settings'
                      ? 'bg-white text-slate-900 shadow-2xs font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  Zoho Gateway
                </button>
              </>
            )}

            {isSuperAdmin && (
              <button
                onClick={() => setActiveTab('companies')}
                className={`px-3 py-1.5 rounded-md font-semibold transition cursor-pointer inline-flex items-center space-x-1 ${
                  activeTab === 'companies'
                    ? 'bg-slate-900 text-white shadow-2xs font-bold'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Companies</span>
              </button>
            )}
          </nav>

          {/* Right Section */}
          <div className="flex items-center space-x-2 shrink-0">
            {/* Zoho Reference Data Refresh Pill */}
            {onSyncNow && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncing}
                className="hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition shadow-2xs disabled:opacity-50 cursor-pointer"
                title="Refresh active company's Zoho Accounts, Projects & live balances (never pushes unexported drafts)"
              >
                <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin text-blue-600' : 'text-slate-400'}`} />
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isSyncing
                      ? 'bg-blue-500 animate-pulse'
                      : isMock
                      ? 'bg-amber-500'
                      : isConnected
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                  }`}
                ></span>
                <span className="text-[11px] text-slate-700 font-medium">
                  {isSyncing ? 'Refreshing...' : isMock ? 'Sandbox' : isConnected ? 'Zoho Ready' : 'Zoho Offline'}
                </span>
              </button>
            )}

            {installPrompt && (
              <button
                onClick={handleInstallApp}
                className="hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Install</span>
              </button>
            )}

            {!isOnline && (
              <div className="inline-flex items-center space-x-1 px-2 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                <span className="hidden sm:inline">Offline ({offlineCount})</span>
              </div>
            )}

            {/* User Chip */}
            <div className="flex items-center space-x-2 pl-2 border-l border-slate-200">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs font-mono shrink-0">
                {getInitials(currentUser?.name)}
              </div>
              <div className="hidden lg:block text-left text-xs">
                <span className="font-semibold text-slate-900 block truncate max-w-[120px] leading-tight">
                  {currentUser?.name || 'User'}
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {isSuperAdmin ? 'Super Admin' : (currentUser?.employee_code || (isAdmin ? 'Admin' : 'Staff'))}
                </span>
              </div>
            </div>

            <button
              onClick={onLogout}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
