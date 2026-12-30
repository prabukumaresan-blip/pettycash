import React, { useState, useEffect, useCallback } from 'react';
import Navbar from './components/Navbar';
import MobileBottomNav from './components/MobileBottomNav';
import OfflineBanner from './components/OfflineBanner';
import LogExpenseModal from './components/LogExpenseModal';
import ExportSyncModal from './components/ExportSyncModal';
import EmployeeModal from './components/EmployeeModal';
import CompanyModal from './components/CompanyModal';
import ReceiptViewerModal from './components/ReceiptViewerModal';
import DashboardView from './views/DashboardView';
import ReportsView from './views/ReportsView';
import EmployeesView from './views/EmployeesView';
import ZohoSettingsView from './views/ZohoSettingsView';
import CompaniesView from './views/CompaniesView';
import LoginView from './views/LoginView';
import { api } from './utils/api';

export default function App() {
  // Authentication & Active User
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);

  // Multi-Company State
  const [companies, setCompanies] = useState([]);
  const [activeCompany, setActiveCompany] = useState(null);

  const [activeTab, setActiveTab] = useState('dashboard');
  const [employees, setEmployees] = useState([]);
  const [currentEmployee, setCurrentEmployee] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [zohoStatus, setZohoStatus] = useState(null);
  const [categories, setCategories] = useState([]);
  const [zohoAccounts, setZohoAccounts] = useState([]);
  const [projects, setProjects] = useState([]);

  // Connectivity & Offline Drafts
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueue, setOfflineQueue] = useState([]);
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [isSyncingRefData, setIsSyncingRefData] = useState(false);

  // Modals
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [modalTargetEmployee, setModalTargetEmployee] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState(null);
  const [activeReceipt, setActiveReceipt] = useState(null); // { url, fileName }

  // Centralized Export & Zoho Sync Modal
  const [exportModalState, setExportModalState] = useState({
    isOpen: false,
    expenses: [],
    defaultFormat: 'pdf',
    reportId: null
  });

  // Notification Toast
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg, type = 'success') => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 4500);
  }, []);

  // Check existing session + OAuth callback query params on launch
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const cbCompanyId = urlParams.get('company_id');
      if (cbCompanyId) {
        api.setActiveCompanyId(cbCompanyId);
      }
      if (urlParams.get('zoho_connected') === 'true') {
        showToast('Connected to Zoho Books! Reference data synced (drafts remain local until exported).', 'success');
        setActiveTab('settings');
        window.history.replaceState({}, document.title, window.location.pathname);
      } else if (urlParams.get('zoho_error')) {
        showToast('Zoho OAuth Error: ' + urlParams.get('zoho_error'), 'error');
        setActiveTab('settings');
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }

    const stored = api.getStoredUser();
    if (stored) {
      api.getMe()
        .then((res) => {
          if (res.success && res.user && api.getStoredUser()) {
            setCurrentUser(res.user);
            setCurrentEmployee(res.user);
            const list = res.companies || (res.company ? [res.company] : []);
            setCompanies(list);
            const activeId = api.getActiveCompanyId();
            const chosen = list.find((c) => c.id === activeId) || res.company || list[0] || null;
            setActiveCompany(chosen);
            if (chosen?.id) api.setActiveCompanyId(chosen.id);
          } else {
            api.logout();
            setCurrentUser(null);
            setCurrentEmployee(null);
          }
        })
        .catch(() => {
          if (api.getStoredUser()) {
            setCurrentUser(stored);
            setCurrentEmployee(stored);
          }
        })
        .finally(() => {
          setIsAuthChecking(false);
        });
    } else {
      setIsAuthChecking(false);
    }
  }, [showToast]);

  // Load company list (for Super Admin stats & switcher)
  const loadCompaniesList = useCallback(async (userOverride = null) => {
    const user = userOverride || currentUser || api.getStoredUser();
    if (!user) return;
    try {
      const res = await api.getCompanies(Boolean(user.is_super_admin));
      if (res.success && Array.isArray(res.companies)) {
        setCompanies(res.companies);
        const currentId = api.getActiveCompanyId();
        const found = res.companies.find((c) => c.id === currentId) || res.companies[0] || null;
        if (found) {
          setActiveCompany(found);
          if (found.id !== currentId) api.setActiveCompanyId(found.id);
        }
      }
    } catch {}
  }, [currentUser]);

  // Load all server-authoritative data for the currently active company
  const loadAllData = useCallback(async (userOverride = null, forceRefreshBalances = false) => {
    const stored = api.getStoredUser();
    const user = userOverride || currentUser || stored;
    if (!user || !stored) return;

    try {
      const [compRes, empRes, expRes, zRes, coaRes, projRes] = await Promise.allSettled([
        api.getCompanies(Boolean(user.is_super_admin)),
        api.getEmployees(forceRefreshBalances),
        api.getExpenses(),
        api.getZohoStatus(),
        api.getChartOfAccounts(),
        api.getZohoProjects()
      ]);

      if (!api.getStoredUser()) return;

      if (compRes.status === 'fulfilled' && compRes.value?.success && Array.isArray(compRes.value.companies)) {
        setCompanies(compRes.value.companies);
        const activeId = api.getActiveCompanyId();
        const matchedComp =
          compRes.value.companies.find((c) => c.id === activeId) ||
          compRes.value.companies[0] ||
          null;
        if (matchedComp) {
          setActiveCompany(matchedComp);
        }
      }

      if (empRes.status === 'fulfilled' && empRes.value?.success && empRes.value.employees) {
        setEmployees(empRes.value.employees);
        const self = empRes.value.employees.find(
          (e) => e.id === user.id || (e.email && e.email.toLowerCase() === user.email?.toLowerCase())
        ) || empRes.value.employees[0] || user;
        setCurrentEmployee(self);
        try {
          const currentStored = api.getStoredUser();
          if (currentStored && currentStored.id === self.id) {
            localStorage.setItem('petty_cash_user', JSON.stringify({ ...currentStored, ...self }));
          }
        } catch {}
      }

      if (expRes.status === 'fulfilled' && expRes.value?.success && Array.isArray(expRes.value.expenses)) {
        setExpenses(expRes.value.expenses);
      }

      if (zRes.status === 'fulfilled' && zRes.value?.success) {
        setZohoStatus(zRes.value);
      }

      if (coaRes.status === 'fulfilled' && coaRes.value?.success) {
        if (coaRes.value.accounts) setZohoAccounts(coaRes.value.accounts);
        if (coaRes.value.expense_accounts) setCategories(coaRes.value.expense_accounts);
      }

      if (projRes.status === 'fulfilled' && projRes.value?.success && projRes.value.projects) {
        setProjects(projRes.value.projects);
      }
    } catch (err) {
      console.warn('Data load warning:', err.message);
    }
  }, [currentUser]);

  // Switch active company (Super Admin only)
  const handleSwitchCompany = useCallback(async (companyId, nextTab = null) => {
    if (!currentUser?.is_super_admin) return;
    const target = companies.find((c) => c.id === companyId);
    api.setActiveCompanyId(companyId);
    if (target) setActiveCompany(target);

    // Clear previous company's transient view data immediately to prevent cross-company flash
    setEmployees([]);
    setExpenses([]);
    setZohoStatus(null);
    setZohoAccounts([]);
    setCategories([]);
    setProjects([]);
    if (nextTab) setActiveTab(nextTab);

    if (target) {
      showToast(`Switched to ${target.name} (${target.currency_code || 'OMR'})`, 'info');
    }
    await loadAllData(currentUser);
  }, [currentUser, companies, loadAllData, showToast]);

  // Upload offline drafts to server
  const handleSyncOfflineQueue = useCallback(async () => {
    setIsSyncingOffline(true);
    try {
      const res = await api.syncOfflineQueue();
      if (res.synced > 0) {
        showToast(`Uploaded ${res.synced} offline draft(s) to your workspace (not yet synced to Zoho).`);
        await loadAllData();
      }
      setOfflineQueue(api.getOfflineQueue());
    } catch (err) {
      console.error('Offline queue upload error:', err);
    } finally {
      setIsSyncingOffline(false);
    }
  }, [loadAllData, showToast]);

  // Online / Offline listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      showToast('Network restored. Uploading offline drafts...', 'info');
      handleSyncOfflineQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('You are offline. New expenses will be saved as local drafts.', 'warning');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setOfflineQueue(api.getOfflineQueue());

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [handleSyncOfflineQueue, showToast]);

  useEffect(() => {
    if (currentUser && api.getStoredUser()) {
      loadAllData();
    }
  }, [currentUser, loadAllData]);

  // Safety: reset restricted tabs if user lacks privileges
  useEffect(() => {
    if (!currentUser) return;
    const isAdminUser = currentUser.role === 'admin' || currentUser.is_super_admin;
    if (!isAdminUser && (activeTab === 'employees' || activeTab === 'settings')) {
      setActiveTab('dashboard');
    }
    if (!currentUser.is_super_admin && activeTab === 'companies') {
      setActiveTab('dashboard');
    }
  }, [currentUser, activeTab]);

  // Handle Login Success
  const handleLoginSuccess = async (user, company = null, companyList = []) => {
    setEmployees([]);
    setExpenses([]);
    setZohoAccounts([]);
    setCategories([]);
    setProjects([]);
    setZohoStatus(null);
    setCurrentUser(user);
    setCurrentEmployee(user);
    if (companyList?.length) setCompanies(companyList);
    else if (company) setCompanies([company]);
    if (company) {
      setActiveCompany(company);
      api.setActiveCompanyId(company.id);
    }
    setActiveTab('dashboard');
    showToast(`Welcome back, ${user.name}!`);
    loadAllData(user);
  };

  // Handle Logout
  const handleLogout = () => {
    api.logout();
    setCurrentUser(null);
    setCurrentEmployee(null);
    setActiveCompany(null);
    setCompanies([]);
    setEmployees([]);
    setExpenses([]);
    setZohoStatus(null);
    setZohoAccounts([]);
    setCategories([]);
    setProjects([]);
    setActiveTab('dashboard');
    showToast('Signed out successfully.');
  };

  // Refresh Read-Only Zoho Reference Data for active company
  const handleRefreshZohoReference = async () => {
    setIsSyncingRefData(true);
    try {
      const res = await api.triggerZohoSync();
      if (res.success) {
        showToast(`Refreshed ${activeCompany?.name || 'company'} Zoho Accounts, Projects & live balances.`);
        await loadAllData();
      } else {
        showToast(res.error || 'Could not refresh Zoho reference data', 'error');
      }
    } catch (err) {
      showToast('Zoho refresh error: ' + err.message, 'error');
    } finally {
      setIsSyncingRefData(false);
    }
  };

  // Save / Update Local Draft Expense (ZERO Zoho Books calls!)
  const handleSaveExpense = async (formData, expenseId = null) => {
    if (expenseId) {
      const res = await api.updateExpense(expenseId, formData);
      if (res && res.success) {
        if (res.expense) {
          setExpenses((prev) => prev.map((e) => (String(e.id) === String(expenseId) ? res.expense : e)));
        }
        showToast(res.message || 'Draft expense updated locally.');
        await loadAllData();
      } else {
        throw new Error(res?.error || 'Failed to update draft expense');
      }
    } else {
      const res = await api.saveExpense(formData);
      if (res && res.offline) {
        showToast('Saved offline as local draft.', 'warning');
        setOfflineQueue(api.getOfflineQueue());
      } else if (res && res.success) {
        showToast('Saved as local draft — will sync to Zoho Books when exported.');
        await loadAllData();
      } else {
        throw new Error(res?.error || 'Failed to save draft expense');
      }
    }
  };

  // Delete Unexported Expense
  const handleDeleteExpense = async (expenseOrId) => {
    const expenseObj = typeof expenseOrId === 'object'
      ? expenseOrId
      : expenses.find((e) => String(e.id) === String(expenseOrId));
    const id = expenseObj?.id || expenseOrId;

    if (expenseObj && expenseObj.is_exported) {
      showToast('Exported expenses are locked. An Admin must recall/unlock them first.', 'error');
      return;
    }

    const wasSyncedBefore = Boolean(expenseObj?.zoho_journal_id);
    const confirmMsg = wasSyncedBefore
      ? 'This recalled expense was previously synced to Zoho Books. Deleting it will also remove it from Zoho Books. Continue?'
      : 'Delete this local draft expense? (It has not been sent to Zoho Books.)';

    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await api.deleteExpense(id);
      if (res.success) {
        showToast(res.message || 'Draft expense deleted.', 'success');
        await loadAllData();
      } else {
        showToast(res.error || 'Failed to delete expense', 'error');
      }
    } catch (err) {
      showToast('Delete error: ' + err.message, 'error');
    }
  };

  // Open Centralized Export & Zoho Sync Modal
  const handleOpenExportModal = (targetExpenses = [], defaultFormat = 'pdf', reportId = null) => {
    if (!Array.isArray(targetExpenses) || targetExpenses.length === 0) {
      showToast('Select at least one expense to export and sync to Zoho Books.', 'warning');
      return;
    }
    setExportModalState({
      isOpen: true,
      expenses: targetExpenses,
      defaultFormat,
      reportId
    });
  };

  const handleExportSyncComplete = async (result) => {
    await loadAllData(null, true);
    if (result?.success) {
      showToast(
        `Exported & synced ${result.exported_count} expense(s) to Zoho Books (${result.report_id})!`,
        'success'
      );
    } else if (result?.partial) {
      showToast(
        `Partial sync: ${result.exported_count} synced & exported, ${result.failed_count} failed (kept as drafts).`,
        'warning'
      );
    } else if (result?.failed_count > 0) {
      showToast(
        `Zoho sync failed for ${result.failed_count} expense(s). Review errors and retry.`,
        'error'
      );
    }
  };

  // Recall / Unlock Exported Expense
  const handleRequestExpenseRecall = async (expense) => {
    const isAdminUser = currentUser?.role === 'admin' || currentUser?.is_super_admin;
    if (isAdminUser) {
      if (!window.confirm(`Unlock "${expense.description}" from the exported archive? If edited, changes will update Zoho Books on next export.`)) {
        return;
      }
      try {
        const res = await api.requestExpenseRecall(expense.id, 'Admin direct recall');
        if (res.success) {
          showToast(res.message || 'Expense unlocked for editing.', 'success');
          await loadAllData();
        } else {
          showToast(res.error || 'Failed to unlock expense', 'error');
        }
      } catch (err) {
        showToast('Recall error: ' + err.message, 'error');
      }
    } else {
      const reason = window.prompt(
        `Request Admin approval to unlock "${expense.description}" from the exported report.\nReason:`,
        'Correction required'
      );
      if (reason === null) return;
      try {
        const res = await api.requestExpenseRecall(expense.id, reason);
        if (res.success) {
          showToast('Recall request submitted for Admin approval.', 'success');
          await loadAllData();
        } else {
          showToast(res.error || 'Failed to submit recall request', 'error');
        }
      } catch (err) {
        showToast('Recall error: ' + err.message, 'error');
      }
    }
  };

  // Employee CRUD (Admin / Super Admin)
  const handleSaveEmployee = async (employeeData) => {
    const res = await api.saveEmployee(employeeData);
    if (res.success) {
      showToast(employeeData.id ? 'Employee updated successfully!' : 'New employee profile created!');
      await loadAllData();
      return res;
    } else {
      throw new Error(res.error || 'Failed to save employee profile');
    }
  };

  const handleDeleteEmployee = async (id, isHardDelete = false) => {
    const msg = isHardDelete
      ? 'Permanently delete this team member? This cannot be undone.'
      : 'Deactivate this team member?';
    if (!window.confirm(msg)) return;
    try {
      const res = await api.deleteEmployee(id, isHardDelete);
      if (res.success) {
        showToast(isHardDelete ? 'Employee permanently deleted' : 'Employee deactivated');
        await loadAllData();
      } else {
        showToast(res.error || 'Failed to remove employee', 'error');
      }
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
    }
  };

  const handleCreateZohoAccountForEmployee = async (id) => {
    try {
      const res = await api.createZohoAccountForEmployee(id);
      if (res.success) {
        showToast('Zoho Petty Cash account linked: ' + res.employee.petty_cash_account_name);
        await loadAllData();
      }
    } catch (err) {
      showToast('Could not link Zoho account: ' + err.message, 'error');
    }
  };

  // Company CRUD (Super Admin only)
  const handleCompanySaved = async (savedCompany, isNew) => {
    showToast(isNew ? `Company "${savedCompany.name}" created! Configure Zoho Books next.` : `Company "${savedCompany.name}" updated.`);
    await loadCompaniesList();
    if (isNew && savedCompany?.id) {
      await handleSwitchCompany(savedCompany.id, 'settings');
    } else if (activeCompany?.id === savedCompany?.id) {
      setActiveCompany(savedCompany);
      await loadAllData();
    }
  };

  const handleDeleteCompany = async (comp) => {
    const isHard = comp.is_active === false;
    const msg = isHard
      ? `Permanently delete "${comp.name}"? Only allowed if no staff or expenses remain.`
      : `Deactivate "${comp.name}"? Staff in this company will not be able to sign in while archived.`;
    if (!window.confirm(msg)) return;
    try {
      const res = await api.deleteCompany(comp.id, isHard);
      if (res.success) {
        showToast(res.message || 'Company updated');
        if (activeCompany?.id === comp.id) {
          api.setActiveCompanyId('comp-bright-flowers');
        }
        await loadAllData();
      } else {
        showToast(res.error || 'Could not remove company', 'error');
      }
    } catch (err) {
      showToast('Error: ' + err.message, 'error');
    }
  };

  // Auth loading splash
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white">
        <div className="w-16 h-16 rounded-2xl bg-white/95 p-2.5 flex items-center justify-center shadow-2xl shadow-blue-500/20 mb-5">
          <img src="/logo-192.png" alt="PettyCash Pro" className="w-full h-full object-contain animate-pulse" />
        </div>
        <div className="w-7 h-7 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mb-3"></div>
        <div className="text-sm font-semibold text-slate-300">Loading PettyCash Pro...</div>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  const isSuperAdmin = Boolean(currentUser.is_super_admin);
  const isAdmin = currentUser.role === 'admin' || isSuperAdmin;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans pb-20 md:pb-8">
      <OfflineBanner
        offlineCount={offlineQueue.length}
        onSyncOffline={handleSyncOfflineQueue}
        isSyncing={isSyncingOffline}
      />

      <Navbar
        currentUser={currentUser}
        activeCompany={activeCompany}
        companies={companies}
        onSwitchCompany={handleSwitchCompany}
        onLogout={handleLogout}
        zohoStatus={zohoStatus}
        isOnline={isOnline}
        offlineCount={offlineQueue.length}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onSyncNow={handleRefreshZohoReference}
        isSyncing={isSyncingRefData}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {activeTab === 'dashboard' && (
          <DashboardView
            currentEmployee={currentEmployee || currentUser}
            currentUser={currentUser}
            activeCompany={activeCompany}
            employees={employees}
            expenses={expenses}
            zohoStatus={zohoStatus}
            onOpenLogModal={(targetEmp = null) => {
              setModalTargetEmployee(targetEmp);
              setEditingExpense(null);
              setIsLogModalOpen(true);
            }}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setIsLogModalOpen(true);
            }}
            onDeleteExpense={handleDeleteExpense}
            onOpenExportModal={handleOpenExportModal}
            onViewReceipt={(url, fileName) => setActiveReceipt({ url, fileName })}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsView
            expenses={expenses}
            employees={employees}
            currentUser={currentUser}
            activeCompany={activeCompany}
            onRequestRecall={handleRequestExpenseRecall}
            onViewReceipt={(url, fileName) => setActiveReceipt({ url, fileName })}
          />
        )}

        {isAdmin && activeTab === 'employees' && (
          <EmployeesView
            employees={employees}
            activeCompany={activeCompany}
            onOpenEmployeeModal={(emp) => {
              setEditingEmployee(emp);
              setIsEmployeeModalOpen(true);
            }}
            onDeleteEmployee={handleDeleteEmployee}
            onCreateZohoAccount={handleCreateZohoAccountForEmployee}
            onRefresh={() => loadAllData()}
          />
        )}

        {isAdmin && activeTab === 'settings' && (
          <ZohoSettingsView
            zohoStatus={zohoStatus}
            activeCompany={activeCompany}
            onRefreshZohoStatus={loadAllData}
            onSyncNow={handleRefreshZohoReference}
            isSyncing={isSyncingRefData}
          />
        )}

        {isSuperAdmin && activeTab === 'companies' && (
          <CompaniesView
            companies={companies}
            activeCompany={activeCompany}
            onSelectCompany={(companyId, nextTab) => handleSwitchCompany(companyId, nextTab)}
            onOpenCompanyModal={(comp) => {
              setEditingCompany(comp);
              setIsCompanyModalOpen(true);
            }}
            onDeleteCompany={handleDeleteCompany}
            onRefresh={() => loadCompaniesList()}
          />
        )}
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenLogModal={(targetEmp = null) => {
          setModalTargetEmployee(targetEmp);
          setEditingExpense(null);
          setIsLogModalOpen(true);
        }}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      {/* Log / Edit Local Draft Expense Modal */}
      <LogExpenseModal
        isOpen={isLogModalOpen}
        onClose={() => {
          setIsLogModalOpen(false);
          setModalTargetEmployee(null);
          setEditingExpense(null);
        }}
        currentEmployee={modalTargetEmployee || currentEmployee || currentUser}
        currentUser={currentUser}
        activeCompany={activeCompany}
        employees={employees}
        categories={categories}
        projects={projects}
        onExpenseSaved={handleSaveExpense}
        editExpense={editingExpense}
      />

      {/* Centralized Export & Zoho Sync Modal */}
      <ExportSyncModal
        isOpen={exportModalState.isOpen}
        expenses={exportModalState.expenses}
        employees={employees}
        activeCompany={activeCompany}
        zohoStatus={zohoStatus}
        defaultFormat={exportModalState.defaultFormat}
        defaultReportId={exportModalState.reportId}
        onClose={() => setExportModalState({ isOpen: false, expenses: [], defaultFormat: 'pdf', reportId: null })}
        onComplete={handleExportSyncComplete}
        onGoToExportCenter={() => setActiveTab('reports')}
      />

      {/* Employee Management Modal (Admin / Super Admin) */}
      {isAdmin && (
        <EmployeeModal
          isOpen={isEmployeeModalOpen}
          onClose={() => {
            setIsEmployeeModalOpen(false);
            setEditingEmployee(null);
          }}
          employee={editingEmployee}
          activeCompany={activeCompany}
          projects={projects}
          zohoAccounts={zohoAccounts}
          onSaveEmployee={handleSaveEmployee}
        />
      )}

      {/* Company Create / Edit Modal (Super Admin only) */}
      {isSuperAdmin && (
        <CompanyModal
          isOpen={isCompanyModalOpen}
          onClose={() => {
            setIsCompanyModalOpen(false);
            setEditingCompany(null);
          }}
          company={editingCompany}
          onSaved={handleCompanySaved}
        />
      )}

      {/* Receipt Attachment Viewer Modal */}
      {activeReceipt && (
        <ReceiptViewerModal
          receiptUrl={activeReceipt.url}
          fileName={activeReceipt.fileName}
          onClose={() => setActiveReceipt(null)}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 animate-slide-up">
          <div
            className={`px-4 py-2.5 rounded-lg shadow-lg border text-xs font-semibold flex items-center space-x-2 max-w-md ${
              toastMessage.type === 'error'
                ? 'bg-rose-900 text-white border-rose-800'
                : toastMessage.type === 'warning'
                ? 'bg-amber-900 text-white border-amber-800'
                : 'bg-slate-900 text-white border-slate-800'
            }`}
          >
            <span>{toastMessage.msg}</span>
          </div>
        </div>
      )}
    </div>
  );
}
