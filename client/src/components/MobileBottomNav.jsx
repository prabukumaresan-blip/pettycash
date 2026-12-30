import React from 'react';
import {
  Wallet,
  UploadCloud,
  Plus,
  Users,
  Settings,
  Building2,
  LogOut
} from 'lucide-react';

export default function MobileBottomNav({
  activeTab,
  setActiveTab,
  onOpenLogModal,
  currentUser,
  onLogout
}) {
  const isSuperAdmin = Boolean(currentUser?.is_super_admin);
  const isAdmin = currentUser?.role === 'admin' || isSuperAdmin;

  if (!isAdmin) {
    return (
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 safe-bottom shadow-md">
        <div className="grid grid-cols-4 h-14 items-center px-2">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center justify-center py-1 transition ${
              activeTab === 'dashboard' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <Wallet className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">Workspace</span>
          </button>

          <div className="flex items-center justify-center -mt-4">
            <button
              onClick={() => onOpenLogModal()}
              aria-label="Log New Expense"
              className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md hover:bg-blue-700 transition border border-blue-500"
            >
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </button>
          </div>

          <button
            onClick={() => setActiveTab('reports')}
            className={`flex flex-col items-center justify-center py-1 transition ${
              activeTab === 'reports' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <UploadCloud className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">Export</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex flex-col items-center justify-center py-1 text-slate-400 hover:text-slate-700 transition"
            title="Sign Out"
          >
            <LogOut className="w-5 h-5" />
            <span className="text-[10px] mt-0.5">Exit</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 safe-bottom shadow-md">
      <div className="grid grid-cols-6 h-14 items-center px-1">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center py-1 transition ${
            activeTab === 'dashboard' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span className="text-[9px] mt-0.5">Logs</span>
        </button>

        <button
          onClick={() => setActiveTab('reports')}
          className={`flex flex-col items-center justify-center py-1 transition ${
            activeTab === 'reports' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <UploadCloud className="w-4 h-4" />
          <span className="text-[9px] mt-0.5">Export</span>
        </button>

        <div className="flex items-center justify-center -mt-4">
          <button
            onClick={() => onOpenLogModal()}
            aria-label="Log New Expense"
            className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md hover:bg-blue-700 transition border border-blue-500"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>

        <button
          onClick={() => setActiveTab('employees')}
          className={`flex flex-col items-center justify-center py-1 transition ${
            activeTab === 'employees' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="text-[9px] mt-0.5">Staff</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`flex flex-col items-center justify-center py-1 transition ${
            activeTab === 'settings' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span className="text-[9px] mt-0.5">Zoho</span>
        </button>

        {isSuperAdmin ? (
          <button
            onClick={() => setActiveTab('companies')}
            className={`flex flex-col items-center justify-center py-1 transition ${
              activeTab === 'companies' ? 'text-blue-700 font-bold' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span className="text-[9px] mt-0.5">Firms</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onLogout}
            className="flex flex-col items-center justify-center py-1 text-slate-400 hover:text-slate-700 transition"
          >
            <LogOut className="w-4 h-4" />
            <span className="text-[9px] mt-0.5">Exit</span>
          </button>
        )}
      </div>
    </div>
  );
}
