import React, { useState, useEffect } from 'react';
import {
  Settings,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  CloudOff,
  SearchCheck,
  Building2,
  Lock
} from 'lucide-react';
import { api } from '../utils/api';

export default function ZohoSettingsView({
  zohoStatus,
  activeCompany = null,
  onRefreshZohoStatus,
  onSyncNow,
  isSyncing
}) {
  const [activeTab, setActiveTab] = useState('oauth'); // 'oauth', 'accounts', 'projects', 'logs'
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState(
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/zoho/callback`
      : 'https://pettycash-pearl.vercel.app/api/zoho/callback'
  );
  const [organizationId, setOrganizationId] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [dcRegion, setDcRegion] = useState('com');
  const [mockMode, setMockMode] = useState(false);

  const [organizations, setOrganizations] = useState([]);
  const [isLoadingOrgs, setIsLoadingOrgs] = useState(false);
  const [isCopyingOAuth, setIsCopyingOAuth] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [projects, setProjects] = useState([]);
  const [syncLogs, setSyncLogs] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState(null);

  useEffect(() => {
    setOrganizations([]);
    setReconcileResult(null);
    setSaveMessage('');
    setClientSecret('');
  }, [activeCompany?.id]);

  useEffect(() => {
    if (zohoStatus?.config) {
      const c = zohoStatus.config;
      setClientId(c.raw_client_id || '');
      if (c.redirect_uri) setRedirectUri(c.redirect_uri);
      setOrganizationId(c.organization_id || '');
      setOrganizationName(c.organization_name || activeCompany?.name || '');
      setDcRegion(c.dc_region || 'com');
      setMockMode(Boolean(c.mock_mode));
    }
  }, [zohoStatus, activeCompany?.name]);

  useEffect(() => {
    if (activeTab === 'accounts') {
      api.getChartOfAccounts().then((res) => setAccounts(res.accounts || []));
    } else if (activeTab === 'projects') {
      api.getZohoProjects().then((res) => setProjects(res.projects || []));
    } else if (activeTab === 'logs') {
      api.getSyncLogs().then((res) => setSyncLogs(res.logs || []));
    }
  }, [activeTab, activeCompany?.id]);

  const handleFetchOrganizations = async () => {
    setIsLoadingOrgs(true);
    setSaveMessage('');
    try {
      const res = await api.getZohoOrganizations();
      if (res.success && Array.isArray(res.organizations)) {
        setOrganizations(res.organizations);
        if (res.organizations.length === 0) {
          setSaveMessage('No Zoho Books organizations returned for this OAuth token.');
        } else {
          setSaveMessage(`Found ${res.organizations.length} Zoho Books organization(s). Select one below and click Save.`);
        }
      } else {
        setSaveMessage('Error fetching organizations: ' + (res.error || 'Connect OAuth 2.0 first.'));
      }
    } catch (err) {
      setSaveMessage('Error fetching organizations: ' + err.message);
    } finally {
      setIsLoadingOrgs(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveMessage('');

    try {
      const payload = {
        organization_id: organizationId,
        organization_name: organizationName,
        dc_region: dcRegion,
        mock_mode: mockMode
      };
      if (clientId) payload.client_id = clientId;
      if (clientSecret) payload.client_secret = clientSecret;
      if (redirectUri) payload.redirect_uri = redirectUri;

      await api.updateZohoSettings(payload);
      setSaveMessage('Zoho Books configuration saved.');
      await onRefreshZohoStatus();
    } catch (err) {
      setSaveMessage('Error: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyPrimaryOAuth = async () => {
    setIsCopyingOAuth(true);
    setSaveMessage('');
    try {
      const res = await api.copyZohoOAuth('comp-bright-flowers', organizationId, organizationName || activeCompany?.name || '');
      if (res.success) {
        setSaveMessage(res.message || 'Linked Zoho Books OAuth from Bright Flowers. Click Fetch Orgs to pick your Organization ID.');
        await onRefreshZohoStatus();
      } else {
        setSaveMessage('Error: ' + (res.error || 'Could not copy Zoho OAuth'));
      }
    } catch (err) {
      setSaveMessage('Error: ' + err.message);
    } finally {
      setIsCopyingOAuth(false);
    }
  };

  const handleConnectOAuth = async () => {
    try {
      const res = await api.getZohoAuthUrl();
      if (res.url) window.location.href = res.url;
    } catch (err) {
      alert('Could not start OAuth flow: ' + err.message);
    }
  };

  const handleReconcile = async () => {
    setIsReconciling(true);
    setReconcileResult(null);
    try {
      const res = await api.reconcileExportedExpenses();
      if (res.success && res.result) {
        setReconcileResult(res.result);
      } else {
        setReconcileResult({ error: res.error || 'Reconciliation failed' });
      }
    } catch (err) {
      setReconcileResult({ error: err.message });
    } finally {
      setIsReconciling(false);
    }
  };

  const isConnected = zohoStatus?.config?.is_connected;
  const isMock = zohoStatus?.config?.mock_mode;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Settings className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Zoho Books Gateway — {activeCompany?.name || 'Active Company'}
            </h2>
            {activeCompany?.code && (
              <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {activeCompany.code} • {activeCompany.currency_code || 'OMR'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Isolated Zoho Books OAuth 2.0 Credentials, Chart of Accounts, Projects & Live Petty Cash Balances for this company
          </p>
        </div>

        <div className="flex items-center space-x-2 flex-wrap gap-y-2">
          <button
            onClick={handleReconcile}
            disabled={isReconciling}
            className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs border border-slate-200 flex items-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
            title="Verify already-exported expenses exist in Zoho Books (never touches local drafts)"
          >
            <SearchCheck className={`w-3.5 h-3.5 text-slate-500 ${isReconciling ? 'animate-pulse' : ''}`} />
            <span>{isReconciling ? 'Checking Zoho...' : 'Verify Exported Records'}</span>
          </button>

          <button
            onClick={onSyncNow}
            disabled={isSyncing}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs border border-slate-800 flex items-center space-x-2 transition disabled:opacity-50 cursor-pointer"
            title="Refresh Accounts, Projects, Contacts & Live Zoho Balances (never pushes draft expenses)"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-300 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Refreshing...' : 'Refresh Reference Data'}</span>
          </button>
        </div>
      </div>

      {/* Export-Gated Sync Policy Banner */}
      <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 flex items-start space-x-3 text-xs text-blue-950">
        <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
        <div>
          <h3 className="font-bold text-blue-900">Export-Gated Sync Architecture Active</h3>
          <p className="text-blue-800 mt-0.5 leading-relaxed">
            New expenses, edits, and deletions stay <strong>100% local</strong> as drafts and are{' '}
            <strong>never automatically pushed to Zoho Books</strong>. Background cron expense pushing and
            auto-pulling are permanently disabled to prevent duplicates and sync conflicts. Expenses are pushed
            to Zoho Books <strong>strictly when exported</strong> via the Export Center or Workspace.
          </p>
        </div>
      </div>

      {/* Reconciliation Result Panel */}
      {reconcileResult && (
        <div
          className={`p-4 rounded-xl border text-xs ${
            reconcileResult.error
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : reconcileResult.missing_in_zoho_count > 0
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          {reconcileResult.error ? (
            <p className="font-bold">Verification error: {reconcileResult.error}</p>
          ) : (
            <div className="space-y-2">
              <p className="font-bold">
                Exported Archive Check Complete: Verified {reconcileResult.verified_count} of {reconcileResult.checked} exported records in Zoho Books.
                {reconcileResult.missing_in_zoho_count > 0 && (
                  <span className="text-amber-800 ml-1">
                    ({reconcileResult.missing_in_zoho_count} missing/deleted in Zoho Books)
                  </span>
                )}
              </p>
              {reconcileResult.missing_in_zoho?.length > 0 && (
                <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                  {reconcileResult.missing_in_zoho.map((m) => (
                    <li key={m.id}>
                      {m.expense_date} — <strong>{m.description}</strong> (Zoho ID: {m.zoho_journal_id})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Connection Status & Telemetry */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center border ${
                isConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {isConnected ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {isConnected ? 'Zoho Books Connected' : 'Zoho Books Not Connected'}
                </h3>
                {isMock && (
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                    Sandbox / Mock Mode
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {organizationName || activeCompany?.name || 'Company'} • Org ID: {organizationId || 'Not set'} • DC: .{dcRegion}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 flex-wrap gap-y-2">
            {!isConnected && activeCompany?.id && activeCompany.id !== 'comp-bright-flowers' && (
              <button
                type="button"
                onClick={handleCopyPrimaryOAuth}
                disabled={isCopyingOAuth}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                title="Reuse the same Zoho Books OAuth login as Bright Flowers for another organization under the same Zoho account"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{isCopyingOAuth ? 'Linking...' : 'Use Same Zoho Login as Bright Flowers'}</span>
              </button>
            )}

            <button
              onClick={handleConnectOAuth}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 shadow-2xs transition flex items-center space-x-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
              <span>{isConnected ? 'Re-authorize OAuth 2.0' : 'Connect with Zoho Books'}</span>
            </button>
          </div>
        </div>

        {/* Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Accounts</span>
            <div className="text-base font-bold text-slate-900 mt-0.5 font-mono">{zohoStatus?.counts?.accounts || 0}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Projects</span>
            <div className="text-base font-bold text-slate-900 mt-0.5 font-mono">{zohoStatus?.counts?.projects || 0}</div>
          </div>
          <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200">
            <span className="text-[10px] font-semibold text-amber-800 uppercase tracking-wider flex items-center space-x-1">
              <CloudOff className="w-3 h-3" />
              <span>Local Drafts</span>
            </span>
            <div className="text-base font-bold text-amber-900 mt-0.5 font-mono">
              {zohoStatus?.counts?.unsynced_drafts ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
            <span className="text-[10px] font-semibold text-emerald-800 uppercase tracking-wider">Exported Synced</span>
            <div className="text-base font-bold text-emerald-900 mt-0.5 font-mono">
              {zohoStatus?.counts?.exported_synced ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Sync Mode</span>
            <div className="text-xs font-bold text-blue-700 mt-1">Export-Gated</div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center space-x-1 overflow-x-auto pb-1 bg-slate-100 p-1 rounded-lg border border-slate-200/80">
        {[
          { id: 'oauth', label: 'OAuth 2.0 Credentials' },
          { id: 'accounts', label: 'Chart of Accounts' },
          { id: 'projects', label: 'Projects' },
          { id: 'logs', label: 'Sync Audit Logs' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab: OAuth */}
      {activeTab === 'oauth' && (
        <form onSubmit={handleSaveSettings} className="bg-white p-6 rounded-xl border border-slate-200 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Zoho Books API Credentials</h3>
              <p className="text-xs text-slate-500">Configure Zoho Developer Console Client ID, Secret & Data Center</p>
            </div>

            <label className="flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={mockMode}
                onChange={(e) => setMockMode(e.target.checked)}
                className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
              />
              <span className="text-xs text-slate-700 font-bold">Simulation Sandbox Mode</span>
            </label>
          </div>

          {saveMessage && (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium">
              {saveMessage}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Zoho Client ID</label>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Zoho Client Secret</label>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="••••••••••••••••"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Organization ID</label>
                <button
                  type="button"
                  onClick={handleFetchOrganizations}
                  disabled={isLoadingOrgs}
                  className="text-[10px] font-bold text-blue-600 hover:underline inline-flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                >
                  <Building2 className="w-3 h-3" />
                  <span>{isLoadingOrgs ? 'Loading...' : 'Fetch Orgs'}</span>
                </button>
              </div>
              <input
                type="text"
                value={organizationId}
                onChange={(e) => setOrganizationId(e.target.value)}
                placeholder="Zoho Organization ID"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Organization Name</label>
              <input
                type="text"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Data Center</label>
              <select
                value={dcRegion}
                onChange={(e) => setDcRegion(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs"
              >
                <option value="com">United States / Global (.com)</option>
                <option value="in">India (.in)</option>
                <option value="eu">European Union (.eu)</option>
                <option value="com.au">Australia (.com.au)</option>
                <option value="jp">Japan (.jp)</option>
                <option value="ca">Canada (.ca)</option>
              </select>
            </div>
          </div>

          {organizations.length > 0 && (
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5">
              <label className="block text-[11px] font-bold text-blue-900">
                Select Zoho Books Organization ({organizations.length} found):
              </label>
              <select
                value={organizationId}
                onChange={(e) => {
                  const chosen = organizations.find((o) => String(o.organization_id) === String(e.target.value));
                  setOrganizationId(e.target.value);
                  if (chosen?.name) setOrganizationName(chosen.name);
                }}
                className="w-full px-3 py-2 rounded-lg border border-blue-200 bg-white text-slate-900 text-xs font-medium"
              >
                <option value="">-- Choose Zoho Organization --</option>
                {organizations.map((o) => (
                  <option key={o.organization_id} value={String(o.organization_id)}>
                    {o.name} (ID: {o.organization_id}{o.currency_code ? ` • ${o.currency_code}` : ''})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Authorized Redirect URI (Shared for All Companies)
              </label>
              <input
                type="text"
                value={redirectUri}
                onChange={(e) => setRedirectUri(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50/50 text-slate-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center space-x-1">
                <Lock className="w-3 h-3 text-slate-400" />
                <span>Default Locked Expense Account (Auto-Detected)</span>
              </label>
              <div className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 text-xs font-mono flex items-center justify-between">
                <span>{zohoStatus?.config?.default_expense_account_name || 'Other Expenses'}</span>
                <span className="text-[10px] text-slate-500">
                  {zohoStatus?.config?.default_expense_account_id || 'Refresh COA to detect'}
                </span>
              </div>
            </div>
          </div>

          {zohoStatus?.webhook_url && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold text-slate-700">Company Webhook URL (Optional):</span>
              <code className="font-mono text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                {zohoStatus.webhook_url}
              </code>
            </div>
          )}

          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition cursor-pointer"
          >
            {isSaving ? 'Saving...' : 'Save Configuration'}
          </button>
        </form>
      )}

      {/* Tab: Chart of Accounts */}
      {activeTab === 'accounts' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Cached Chart of Accounts ({accounts.length})</h3>
            <button
              type="button"
              onClick={async () => {
                const res = await api.getChartOfAccounts(true);
                if (res.accounts) setAccounts(res.accounts);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Refresh from Zoho
            </button>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4">Account ID</th>
                  <th className="py-2.5 px-4">Account Name</th>
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((acc) => (
                  <tr key={acc.account_id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-500">{acc.account_id}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{acc.account_name}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{acc.account_code || '—'}</td>
                    <td className="py-2.5 px-4 capitalize">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          acc.account_type === 'expense' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {acc.account_type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Projects */}
      {activeTab === 'projects' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Cached Zoho Projects ({projects.length})</h3>
            <button
              type="button"
              onClick={async () => {
                const res = await api.getZohoProjects(true);
                if (res.projects) setProjects(res.projects);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Refresh from Zoho
            </button>
          </div>
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4">Project ID</th>
                  <th className="py-2.5 px-4">Project Name</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((proj) => (
                  <tr key={proj.project_id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-500">{proj.project_id}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{proj.project_name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{proj.customer_name || 'Internal'}</td>
                    <td className="py-2.5 px-4 capitalize">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700">
                        {proj.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Sync Audit Logs */}
      {activeTab === 'logs' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Export & Sync Audit Trail</h3>
            <button
              type="button"
              onClick={() => api.getSyncLogs().then((res) => setSyncLogs(res.logs || []))}
              className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Refresh Logs
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {syncLogs.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">No sync events recorded yet.</p>
            ) : (
              syncLogs.map((log) => (
                <div key={log.id} className="p-3.5 hover:bg-slate-50/80 flex items-start justify-between text-xs gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center space-x-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          log.status === 'success'
                            ? 'bg-emerald-50 text-emerald-700'
                            : log.status === 'failure'
                            ? 'bg-rose-50 text-rose-700'
                            : log.status === 'warning'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {log.status}
                      </span>
                      <span className="font-bold text-slate-800 font-mono">{log.sync_type}</span>
                    </div>
                    {log.details && (
                      <p className="text-slate-500 font-mono text-[11px] truncate max-w-xl">
                        {JSON.stringify(log.details)}
                      </p>
                    )}
                    {log.error_message && (
                      <p className="text-rose-600 font-semibold">{log.error_message}</p>
                    )}
                  </div>
                  <span className="text-slate-400 text-[10px] whitespace-nowrap font-mono">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
