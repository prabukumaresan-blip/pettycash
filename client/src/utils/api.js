// Centralized API client — Export-Gated Zoho Books Synchronization Architecture

const BASE_URL = '/api';

function getStoredUser() {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem('petty_cash_user') || 'null');
  } catch {
    return null;
  }
}

function getAuthHeaders() {
  const user = getStoredUser();
  const headers = {};
  if (user && user.id) {
    headers['x-employee-id'] = user.id;
    headers['Authorization'] = `Bearer pc-token-${user.id}`;
  }
  return headers;
}

async function fetchWithAuth(url, options = {}) {
  const authHeaders = getAuthHeaders();
  const headers = {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    ...authHeaders,
    ...(options.headers || {})
  };

  let fetchUrl = url;
  if (!options.method || options.method.toUpperCase() === 'GET') {
    const separator = fetchUrl.includes('?') ? '&' : '?';
    fetchUrl = `${fetchUrl}${separator}_t=${Date.now()}`;
  }

  return fetch(fetchUrl, {
    ...options,
    cache: 'no-store',
    headers
  });
}

async function safeJson(res) {
  try {
    const text = await res.text();
    return JSON.parse(text);
  } catch {
    if (res.status === 401) {
      return { success: false, error: 'Authentication required. Please log in.' };
    }
    if (res.status === 404) {
      return { success: false, error: 'Resource or API route not found (404).' };
    }
    return { success: false, error: `Server response not valid JSON (HTTP ${res.status})` };
  }
}

function triggerBlobDownload(blob, filename) {
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);
  }, 2000);
}

// One-time cleanup of legacy localStorage state workarounds from pre-redesign versions
function purgeLegacySyncCaches() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('exported_expense_ids');
    localStorage.removeItem('recently_deleted_expenses');
  } catch {}
}

export const api = {
  // Authentication
  getStoredUser() {
    return getStoredUser();
  },

  async login(identifier, password) {
    purgeLegacySyncCaches();
    try {
      localStorage.removeItem('petty_cash_user');
      localStorage.removeItem('cached_expenses');
    } catch {}

    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await safeJson(res);
    if (data.success && data.employee) {
      const userSession = {
        ...data.employee,
        token: data.token
      };
      localStorage.setItem('petty_cash_user', JSON.stringify(userSession));
      return { success: true, user: userSession };
    }
    return data;
  },

  async getMe() {
    purgeLegacySyncCaches();
    try {
      const res = await fetchWithAuth(`${BASE_URL}/auth/me`);
      const data = await safeJson(res);
      if (data.success && data.employee) {
        const current = getStoredUser() || {};
        const updated = { ...current, ...data.employee };
        localStorage.setItem('petty_cash_user', JSON.stringify(updated));
        return { success: true, user: updated };
      }
      return data;
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  async logout() {
    try {
      const user = getStoredUser();
      if (user && user.id) {
        localStorage.removeItem(`cached_expenses_${user.id}`);
      }
      localStorage.removeItem('petty_cash_user');
      localStorage.removeItem('cached_expenses');
      purgeLegacySyncCaches();
      const keys = Object.keys(localStorage);
      for (const k of keys) {
        if (k.startsWith('cached_expenses_')) {
          localStorage.removeItem(k);
        }
      }
    } catch {}

    try {
      await fetchWithAuth(`${BASE_URL}/auth/logout`, { method: 'POST' });
    } catch {}

    return { success: true };
  },

  async checkHealth() {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      return await safeJson(res);
    } catch {
      return { status: 'offline' };
    }
  },

  // Employees
  async getEmployees(forceRefresh = false) {
    const url = forceRefresh ? `${BASE_URL}/employees?refresh=true` : `${BASE_URL}/employees`;
    const res = await fetchWithAuth(url);
    return await safeJson(res);
  },

  async getEmployee(id, forceRefresh = false) {
    const url = forceRefresh ? `${BASE_URL}/employees/${id}?refresh=true` : `${BASE_URL}/employees/${id}`;
    const res = await fetchWithAuth(url);
    return await safeJson(res);
  },

  async saveEmployee(employee) {
    const method = employee.id ? 'PUT' : 'POST';
    const url = employee.id ? `${BASE_URL}/employees/${employee.id}` : `${BASE_URL}/employees`;
    const res = await fetchWithAuth(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(employee)
    });
    return await safeJson(res);
  },

  async deleteEmployee(id, hard = false) {
    const res = await fetchWithAuth(`${BASE_URL}/employees/${id}?hardDelete=${hard}`, {
      method: 'DELETE'
    });
    return await safeJson(res);
  },

  async topupEmployee(id, amount, notes, paymentMode = 'Bank Transfer') {
    const res = await fetchWithAuth(`${BASE_URL}/employees/${id}/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, notes, payment_mode: paymentMode })
    });
    return await safeJson(res);
  },

  async createZohoAccountForEmployee(id) {
    const res = await fetchWithAuth(`${BASE_URL}/employees/${id}/create-zoho-account`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

  // Expenses (100% server-authoritative; offline read fallback only when network is unreachable)
  async getExpenses(filters = {}) {
    const params = new URLSearchParams();
    Object.keys(filters).forEach(k => {
      if (filters[k] !== undefined && filters[k] !== null && filters[k] !== '') {
        params.append(k, filters[k]);
      }
    });

    const user = getStoredUser();
    const cacheKey = user && user.id ? `cached_expenses_${user.id}` : 'cached_expenses';

    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;

      const res = await fetchWithAuth(`${BASE_URL}/expenses?${params.toString()}`, {
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await safeJson(res);
      if (data && data.success && Array.isArray(data.expenses) && Object.keys(filters).length === 0) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(data.expenses));
        } catch {}
      }
      return data;
    } catch {
      const cached = typeof window !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      return {
        success: true,
        expenses: cached ? JSON.parse(cached) : [],
        offline: true
      };
    }
  },

  // Save new expense as LOCAL DRAFT (never touches Zoho Books!)
  async saveExpense(formData) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.queueOfflineExpense(formData);
    }

    try {
      const res = await fetchWithAuth(`${BASE_URL}/expenses`, {
        method: 'POST',
        body: formData
      });
      return await safeJson(res);
    } catch {
      return this.queueOfflineExpense(formData);
    }
  },

  // Update local draft expense (never touches Zoho Books!)
  async updateExpense(id, payload) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}`, {
      method: 'PUT',
      headers: isFormData ? {} : { 'Content-Type': 'application/json' },
      body: isFormData ? payload : JSON.stringify(payload)
    });
    return await safeJson(res);
  },

  // Delete unexported expense
  async deleteExpense(id) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}`, {
      method: 'DELETE'
    });
    return await safeJson(res);
  },

  // Stage / unstage expenses for export (LOCAL ONLY)
  async updateExpensesReportStatus(expenseIds, addedToReport) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/report-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expense_ids: expenseIds, added_to_report: addedToReport })
    });
    return await safeJson(res);
  },

  async toggleExpenseReportStatus(expenseId, addedToReport) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${expenseId}/report-status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ added_to_report: addedToReport })
    });
    return await safeJson(res);
  },

  // Recall / unlock exported expenses
  async requestExpenseRecall(id, reason = '') {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}/request-recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    return await safeJson(res);
  },

  async approveExpenseRecall(id) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}/approve-recall`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

  async rejectExpenseRecall(id) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}/reject-recall`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

  async bulkExpenseRecall(expenseIds, action = 'request', reason = '') {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/bulk-recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expense_ids: expenseIds, action, reason })
    });
    return await safeJson(res);
  },

  // Offline Draft Queue (syncs drafts to app server only — NOT to Zoho Books!)
  queueOfflineExpense(formData) {
    const user = getStoredUser();
    const offlineItem = {
      id: 'offline-' + Date.now(),
      employee_id: formData.get('employee_id') || user?.id,
      expense_date: formData.get('expense_date') || new Date().toISOString().split('T')[0],
      amount: parseFloat(formData.get('amount')),
      category_id: formData.get('category_id'),
      category_name: formData.get('category_name'),
      description: formData.get('description'),
      invoice_number: formData.get('invoice_number') || '',
      project_id: formData.get('project_id'),
      project_name: formData.get('project_name'),
      customer_id: formData.get('customer_id'),
      customer_name: formData.get('customer_name'),
      sync_status: 'pending',
      created_at: new Date().toISOString()
    };

    const existingQueue = JSON.parse(localStorage.getItem('offline_expense_queue') || '[]');
    existingQueue.push(offlineItem);
    localStorage.setItem('offline_expense_queue', JSON.stringify(existingQueue));

    return {
      success: true,
      offline: true,
      message: 'Saved offline as local draft. Will upload to your draft ledger when online.',
      expense: offlineItem
    };
  },

  getOfflineQueue() {
    if (typeof window === 'undefined') return [];
    try {
      return JSON.parse(localStorage.getItem('offline_expense_queue') || '[]');
    } catch {
      return [];
    }
  },

  async syncOfflineQueue() {
    const queue = this.getOfflineQueue();
    if (!queue.length) return { synced: 0, remaining: 0 };

    let synced = 0;
    const remaining = [];

    for (const item of queue) {
      try {
        const formData = new FormData();
        Object.keys(item).forEach(key => {
          if (key !== 'id' && item[key] !== null && item[key] !== undefined) {
            formData.append(key, item[key]);
          }
        });
        const res = await fetchWithAuth(`${BASE_URL}/expenses`, {
          method: 'POST',
          body: formData
        });
        if (res.ok) {
          synced++;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    localStorage.setItem('offline_expense_queue', JSON.stringify(remaining));
    return { synced, remaining: remaining.length };
  },

  // Zoho Books Reference Data & Settings
  async getZohoStatus() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/status`);
    return await safeJson(res);
  },

  async getZohoAuthUrl() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/auth-url`);
    return await safeJson(res);
  },

  async updateZohoSettings(settings) {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    return await safeJson(res);
  },

  // Refreshes Read-Only Reference Data (Chart of Accounts, Projects, Contacts, Live Zoho Balances)
  async triggerZohoSync() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/sync`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

  // Admin-only reconciliation of already-exported expenses against Zoho Books
  async reconcileExportedExpenses() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/reconcile`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

  async getChartOfAccounts(forceRefresh = false) {
    const url = forceRefresh ? `${BASE_URL}/zoho/chart-of-accounts?refresh=true` : `${BASE_URL}/zoho/chart-of-accounts`;
    const res = await fetchWithAuth(url);
    return await safeJson(res);
  },

  async getZohoProjects(forceRefresh = false) {
    const url = forceRefresh ? `${BASE_URL}/zoho/projects?refresh=true` : `${BASE_URL}/zoho/projects`;
    const res = await fetchWithAuth(url);
    return await safeJson(res);
  },

  async getZohoContacts() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/contacts`);
    return await safeJson(res);
  },

  async getSyncLogs() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/sync-logs`);
    return await safeJson(res);
  },

  // Reports & Export-Gated Zoho Sync
  async getReport(filters = {}) {
    const params = new URLSearchParams();
    Object.keys(filters).forEach(k => {
      if (filters[k] !== undefined && filters[k] !== null && filters[k] !== '') {
        params.append(k, filters[k]);
      }
    });
    const res = await fetchWithAuth(`${BASE_URL}/reports?${params.toString()}`);
    return await safeJson(res);
  },

  /**
   * PRIMARY EXPORT GATEWAY:
   * Syncs selected expenses to Zoho Books and locks them as exported.
   * Returns exact per-item success/failure details.
   */
  async exportAndSyncExpenses(expenseIds, reportId = null) {
    const res = await fetchWithAuth(`${BASE_URL}/reports/export-and-sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expense_ids: expenseIds,
        report_id: reportId
      })
    });
    return await safeJson(res);
  },

  // Fetch PDF Statement as a Blob URL for inline viewing inside Export Center
  async previewPdfReport(filters = {}, targetExpenses = null) {
    const user = getStoredUser();
    const expenseIds = targetExpenses && Array.isArray(targetExpenses)
      ? targetExpenses.map(e => e.id).filter(Boolean)
      : (filters.expense_ids ? String(filters.expense_ids).split(',').filter(Boolean) : []);

    const payload = {
      ...filters,
      inline: 'true',
      auth_user_id: user?.id,
      expense_ids: expenseIds.length > 0 ? expenseIds : undefined,
      mark_exported: 'false'
    };

    const res = await fetchWithAuth(`${BASE_URL}/reports/export/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await safeJson(res);
      throw new Error(errData.error || `Failed to load PDF preview (HTTP ${res.status})`);
    }

    const blob = await res.blob();
    return window.URL.createObjectURL(blob);
  },

  // Download PDF Statement (pass mark_exported: 'false' when already synced via exportAndSyncExpenses or reprinting)
  async downloadPdfReport(filters = {}, targetExpenses = null) {
    const user = getStoredUser();
    const expenseIds = targetExpenses && Array.isArray(targetExpenses)
      ? targetExpenses.map(e => e.id).filter(Boolean)
      : (filters.expense_ids ? String(filters.expense_ids).split(',').filter(Boolean) : []);

    const payload = {
      ...filters,
      auth_user_id: user?.id,
      expense_ids: expenseIds.length > 0 ? expenseIds : undefined,
      mark_exported: filters.mark_exported !== undefined ? filters.mark_exported : 'false'
    };

    const res = await fetchWithAuth(`${BASE_URL}/reports/export/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await safeJson(res);
      throw new Error(errData.error || `Failed to generate PDF (HTTP ${res.status})`);
    }

    const blob = await res.blob();
    const reportTag = filters.report_id || targetExpenses?.[0]?.report_id || `petty_cash_statement_${Date.now()}`;
    triggerBlobDownload(blob, `${reportTag}.pdf`);
    return true;
  },

  // Download CSV Spreadsheet
  async downloadCsvReport(filters = {}, targetExpenses = null) {
    const user = getStoredUser();
    const expenseIds = targetExpenses && Array.isArray(targetExpenses)
      ? targetExpenses.map(e => e.id).filter(Boolean)
      : (filters.expense_ids ? String(filters.expense_ids).split(',').filter(Boolean) : []);

    const payload = {
      ...filters,
      auth_user_id: user?.id,
      expense_ids: expenseIds.length > 0 ? expenseIds : undefined,
      mark_exported: filters.mark_exported !== undefined ? filters.mark_exported : 'false'
    };

    const res = await fetchWithAuth(`${BASE_URL}/reports/export/csv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await safeJson(res);
      throw new Error(errData.error || `Failed to generate CSV (HTTP ${res.status})`);
    }

    const blob = await res.blob();
    const reportTag = filters.report_id || targetExpenses?.[0]?.report_id || `petty_cash_statement_${Date.now()}`;
    triggerBlobDownload(blob, `${reportTag}.csv`);
    return true;
  }
};
