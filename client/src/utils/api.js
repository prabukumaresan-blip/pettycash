// Centralized API client with employee auth and offline queuing support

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

  // Add cache-busting timestamp parameter to GET requests to guarantee fresh server data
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

export const api = {
  // Authentication
  getStoredUser() {
    return getStoredUser();
  },

  async login(identifier, password) {
    // Purge any stale user session & cached expenses before logging in
    localStorage.removeItem('petty_cash_user');
    localStorage.removeItem('cached_expenses');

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
    // Purge session synchronously and immediately
    try {
      const user = getStoredUser();
      if (user && user.id) {
        localStorage.removeItem(`cached_expenses_${user.id}`);
      }
      localStorage.removeItem('petty_cash_user');
      localStorage.removeItem('cached_expenses');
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

  async getDemoAccounts() {
    return { success: true, accounts: [] };
  },

  // Check health
  async checkHealth() {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      return await safeJson(res);
    } catch {
      return { status: 'offline' };
    }
  },

  // Employees
  async getEmployees() {
    const res = await fetchWithAuth(`${BASE_URL}/employees`);
    return await safeJson(res);
  },

  async getEmployee(id) {
    const res = await fetchWithAuth(`${BASE_URL}/employees/${id}`);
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

  getDeletedIds() {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem('recently_deleted_expenses');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      // Legacy array format has no timestamps and was easily corrupted by the old auto-purge bug;
      // purge legacy array so it doesn't hide legitimate active expenses!
      if (Array.isArray(parsed)) {
        localStorage.removeItem('recently_deleted_expenses');
        return new Set();
      }
      if (typeof parsed === 'object' && parsed !== null) {
        const now = Date.now();
        const validIds = new Set();
        const validEntries = {};
        for (const [id, timestamp] of Object.entries(parsed)) {
          // Keep deleted ID for only 2 minutes (120,000ms) for optimistic UI hiding
          if (now - Number(timestamp) < 120000) {
            validIds.add(String(id));
            validEntries[id] = timestamp;
          }
        }
        localStorage.setItem('recently_deleted_expenses', JSON.stringify(validEntries));
        return validIds;
      }
      return new Set();
    } catch {
      return new Set();
    }
  },

  addDeletedId(id) {
    if (typeof window === 'undefined' || !id) return;
    try {
      const raw = localStorage.getItem('recently_deleted_expenses');
      let entries = {};
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (typeof parsed === 'object' && !Array.isArray(parsed) && parsed !== null) {
            entries = parsed;
          }
        } catch {}
      }
      entries[String(id)] = Date.now();
      localStorage.setItem('recently_deleted_expenses', JSON.stringify(entries));
    } catch {}
  },

  removeDeletedId(id) {
    if (typeof window === 'undefined' || !id) return;
    try {
      const raw = localStorage.getItem('recently_deleted_expenses');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && !Array.isArray(parsed) && parsed !== null) {
        delete parsed[String(id)];
        localStorage.setItem('recently_deleted_expenses', JSON.stringify(parsed));
      }
    } catch {}
  },

  getExportedIds() {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem('exported_expense_ids');
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  },

  addExportedIds(items = []) {
    if (typeof window === 'undefined' || !items || items.length === 0) return;
    try {
      const current = this.getExportedIds();
      items.forEach(item => {
        if (typeof item === 'object' && item !== null) {
          if (item.id) current.add(String(item.id));
          if (item.zoho_journal_id) current.add(String(item.zoho_journal_id));
        } else if (item) {
          current.add(String(item));
        }
      });
      localStorage.setItem('exported_expense_ids', JSON.stringify(Array.from(current)));

      // Synchronously mark all matching items across all cached_expenses stores
      try {
        const keys = Object.keys(localStorage).filter(k => k.startsWith('cached_expenses'));
        keys.forEach(k => {
          const list = JSON.parse(localStorage.getItem(k) || '[]');
          if (Array.isArray(list) && list.length > 0) {
            let changed = false;
            const updated = list.map(e => {
              if (current.has(String(e.id)) || (e.zoho_journal_id && current.has(String(e.zoho_journal_id)))) {
                changed = true;
                return {
                  ...e,
                  is_exported: true,
                  added_to_report: true,
                  exported_at: e.exported_at || new Date().toISOString()
                };
              }
              return e;
            });
            if (changed) {
              localStorage.setItem(k, JSON.stringify(updated));
            }
          }
        });
      } catch {}
    } catch {}
  },

  removeExportedId(id) {
    if (typeof window === 'undefined' || !id) return;
    try {
      const current = this.getExportedIds();
      current.delete(String(id));
      localStorage.setItem('exported_expense_ids', JSON.stringify(Array.from(current)));
    } catch {}
  },

  // Expenses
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
      const timeoutId = controller ? setTimeout(() => controller.abort(), 7000) : null;

      const res = await fetchWithAuth(`${BASE_URL}/expenses?${params.toString()}`, {
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);

      if (!res.ok) throw new Error('Network error');
      const data = await safeJson(res);
      if (data && data.success && Array.isArray(data.expenses)) {
        try {
          const deletedSet = this.getDeletedIds();
          const exportedSet = this.getExportedIds();
          const cached = JSON.parse(localStorage.getItem(cacheKey) || '[]');
          const cachedMap = new Map();
          cached.forEach(c => {
            if (c.id) cachedMap.set(String(c.id), c);
            if (c.zoho_journal_id) cachedMap.set(String(c.zoho_journal_id), c);
          });

          data.expenses = data.expenses
            .filter(
              (e) => !deletedSet.has(String(e.id)) && (!e.zoho_journal_id || !deletedSet.has(String(e.zoho_journal_id)))
            )
            .map((e) => {
              const c = cachedMap.get(String(e.id)) || (e.zoho_journal_id ? cachedMap.get(String(e.zoho_journal_id)) : null);
              const isExported = Boolean(e.is_exported) ||
                exportedSet.has(String(e.id)) ||
                (e.zoho_journal_id && exportedSet.has(String(e.zoho_journal_id))) ||
                Boolean(c?.is_exported);

              if (isExported) {
                if (e.id) exportedSet.add(String(e.id));
                if (e.zoho_journal_id) exportedSet.add(String(e.zoho_journal_id));
                return {
                  ...e,
                  is_exported: true,
                  exported_at: e.exported_at || c?.exported_at || new Date().toISOString(),
                  added_to_report: true,
                  added_to_report_at: e.added_to_report_at || c?.added_to_report_at || new Date().toISOString(),
                  report_id: e.report_id || c?.report_id || null
                };
              }

              const isAdded = Boolean(e.added_to_report) || Boolean(c?.added_to_report);
              if (isAdded) {
                return {
                  ...e,
                  added_to_report: true,
                  added_to_report_at: e.added_to_report_at || c?.added_to_report_at || new Date().toISOString()
                };
              }
              return e;
            });

          try {
            localStorage.setItem('exported_expense_ids', JSON.stringify(Array.from(exportedSet)));
          } catch {}

          const serverIds = new Set(data.expenses.map((e) => e.id));
          const serverZohoIds = new Set(
            data.expenses.filter((e) => e.zoho_journal_id).map((e) => String(e.zoho_journal_id))
          );
          // Preserve any local expense that has not yet reached the server
          // (either pending sync OR created within the last 24 hours)
          const now = Date.now();
          const localOnly = cached.filter((e) => {
            if (serverIds.has(e.id)) return false;
            if (e.zoho_journal_id && serverZohoIds.has(String(e.zoho_journal_id))) return false;
            if (deletedSet.has(String(e.id))) return false;
            if (e.zoho_journal_id && deletedSet.has(String(e.zoho_journal_id))) return false;
            const isRecent = e.created_at && (now - new Date(e.created_at).getTime() < 24 * 60 * 60 * 1000);
            return e.sync_status === 'pending' || isRecent;
          });
          const merged = [...localOnly, ...data.expenses];
          localStorage.setItem(cacheKey, JSON.stringify(merged));
          data.expenses = merged;
        } catch (e) {
          console.warn('Storage quota warning', e);
        }
      }
      return data;
    } catch {
      const cached = localStorage.getItem(cacheKey);
      const deletedSet = this.getDeletedIds();
      const exportedSet = this.getExportedIds();
      const list = cached ? JSON.parse(cached) : [];
      return {
        success: true,
        expenses: list
          .filter((e) => !deletedSet.has(String(e.id)) && (!e.zoho_journal_id || !deletedSet.has(String(e.zoho_journal_id))))
          .map((e) => exportedSet.has(String(e.id)) || (e.zoho_journal_id && exportedSet.has(String(e.zoho_journal_id)))
            ? { ...e, is_exported: true, added_to_report: true }
            : e
          ),
        offline: true
      };
    }
  },

  async saveExpense(formData) {
    if (!navigator.onLine) {
      return this.queueOfflineExpense(formData);
    }

    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 12000) : null;

      const res = await fetchWithAuth(`${BASE_URL}/expenses`, {
        method: 'POST',
        body: formData,
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);

      const data = await safeJson(res);
      if (data && data.success && data.expense) {
        if (data.expense.id) this.removeDeletedId(data.expense.id);
        if (data.expense.zoho_journal_id) this.removeDeletedId(data.expense.zoho_journal_id);
        const user = getStoredUser();
        const cacheKey = user && user.id ? `cached_expenses_${user.id}` : 'cached_expenses';
        try {
          const current = JSON.parse(localStorage.getItem(cacheKey) || '[]');
          localStorage.setItem(cacheKey, JSON.stringify([data.expense, ...current.filter(e => e.id !== data.expense.id)]));
        } catch {}
      }
      return data;
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: false, error: 'Request timed out after 12 seconds. Please check network connection and retry.' };
      }
      return this.queueOfflineExpense(formData);
    }
  },

  async updateExpense(id, formData) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 12000) : null;

      const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}`, {
        method: 'PUT',
        body: formData,
        signal: controller ? controller.signal : undefined
      });
      if (timeoutId) clearTimeout(timeoutId);
      return await safeJson(res);
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: false, error: 'Request timed out after 12 seconds. Please check network connection and retry.' };
      }
      throw err;
    }
  },

  async deleteExpense(id, zoho_journal_id = null) {
    this.addDeletedId(id);
    if (zoho_journal_id) this.addDeletedId(zoho_journal_id);

    // Clean up all localStorage expense caches immediately
    try {
      const user = getStoredUser();
      const keys = ['cached_expenses'];
      if (user && user.id) keys.push(`cached_expenses_${user.id}`);
      for (const k of keys) {
        const cur = JSON.parse(localStorage.getItem(k) || '[]');
        localStorage.setItem(k, JSON.stringify(cur.filter(e =>
          String(e.id) !== String(id) &&
          (!zoho_journal_id || String(e.zoho_journal_id) !== String(zoho_journal_id)) &&
          (!e.zoho_journal_id || String(e.zoho_journal_id) !== String(id))
        )));
      }
    } catch {}

    const query = zoho_journal_id ? `?zoho_journal_id=${encodeURIComponent(zoho_journal_id)}` : '';
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}${query}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zoho_journal_id })
    });
    const data = await safeJson(res);
    if (data.deleted_id) this.addDeletedId(data.deleted_id);
    if (data.zoho_journal_id) this.addDeletedId(data.zoho_journal_id);

    return data;
  },

  async retryExpenseSync(id) {
    const res = await fetchWithAuth(`${BASE_URL}/expenses/${id}/retry-sync`, {
      method: 'POST'
    });
    return await safeJson(res);
  },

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

  async markExpensesAsExported(expenseIds, reportId = null) {
    const res = await fetchWithAuth(`${BASE_URL}/reports/mark-exported`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expense_ids: expenseIds, report_id: reportId })
    });
    return await safeJson(res);
  },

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

  // Offline Queue handling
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
      message: 'Expense saved offline as draft. Will auto-sync when online.',
      expense: offlineItem
    };
  },

  getOfflineQueue() {
    return JSON.parse(localStorage.getItem('offline_expense_queue') || '[]');
  },

  async syncOfflineQueue() {
    const queue = this.getOfflineQueue();
    if (!queue.length) return { synced: 0 };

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

  // Zoho Books Config & Sync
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

  async triggerZohoSync() {
    const res = await fetchWithAuth(`${BASE_URL}/zoho/sync`, {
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

  // Reports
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

  getCsvExportUrl(filters = {}) {
    const user = getStoredUser();
    const params = new URLSearchParams();
    if (user && user.id) {
      params.append('auth_user_id', user.id);
    }
    const finalFilters = {
      mark_exported: 'true',
      ...filters
    };
    Object.keys(finalFilters).forEach(k => {
      if (finalFilters[k] !== undefined && finalFilters[k] !== null && finalFilters[k] !== '') {
        params.append(k, finalFilters[k]);
      }
    });
    return `${BASE_URL}/reports/export/csv?${params.toString()}`;
  },

  getPdfExportUrl(filters = {}) {
    const user = getStoredUser();
    const params = new URLSearchParams();
    if (user && user.id) {
      params.append('auth_user_id', user.id);
    }
    const finalFilters = {
      mark_exported: 'true',
      ...filters
    };
    Object.keys(finalFilters).forEach(k => {
      if (finalFilters[k] !== undefined && finalFilters[k] !== null && finalFilters[k] !== '') {
        params.append(k, finalFilters[k]);
      }
    });
    return `${BASE_URL}/reports/export/pdf?${params.toString()}`;
  },

  async downloadPdfReport(filters = {}, targetExpenses = null) {
    if (targetExpenses && Array.isArray(targetExpenses) && targetExpenses.length > 0) {
      try {
        const user = getStoredUser();
        const payload = {
          ...filters,
          auth_user_id: user?.id,
          mark_exported: 'true',
          expenses: targetExpenses,
          expense_ids: targetExpenses.map(e => e.id)
        };
        const res = await fetchWithAuth(`${BASE_URL}/reports/export/pdf`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const blob = await res.blob();
          const blobUrl = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = blobUrl;
          a.download = `petty_cash_report_${Date.now()}.pdf`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);
          }, 2000);
          return true;
        }
      } catch (err) {
        console.warn('POST /reports/export/pdf error, falling back to GET:', err.message);
      }
    }

    const url = this.getPdfExportUrl(filters);
    const res = await fetchWithAuth(url);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to download PDF (HTTP ${res.status}): ${errText || res.statusText}`);
    }
    const blob = await res.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = blobUrl;
    a.download = `petty_cash_report_${Date.now()}.pdf`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    }, 2000);
    return true;
  },

  async downloadCsvReport(filters = {}, targetExpenses = null) {
    if (targetExpenses && Array.isArray(targetExpenses) && targetExpenses.length > 0) {
      try {
        const user = getStoredUser();
        const payload = {
          ...filters,
          auth_user_id: user?.id,
          mark_exported: 'true',
          expenses: targetExpenses,
          expense_ids: targetExpenses.map(e => e.id)
        };
        const res = await fetchWithAuth(`${BASE_URL}/reports/export/csv`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const blob = await res.blob();
          const blobUrl = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = blobUrl;
          a.download = `petty_cash_report_${Date.now()}.csv`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(blobUrl);
          }, 2000);
          return true;
        }
      } catch (err) {
        console.warn('POST /reports/export/csv error, falling back to GET:', err.message);
      }
    }

    const url = this.getCsvExportUrl(filters);
    const res = await fetchWithAuth(url);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Failed to download CSV (HTTP ${res.status}): ${errText || res.statusText}`);
    }
    const blob = await res.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = blobUrl;
    a.download = `petty_cash_report_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
    }, 2000);
    return true;
  }
};
