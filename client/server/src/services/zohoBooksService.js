const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

const { db } = require('../config/supabase');

class ZohoBooksService {
  // Map DC to endpoints
  getEndpoints(region = 'com') {
    const dc = (region || 'com').toLowerCase();
    switch (dc) {
      case 'in':
        return {
          authUrl: 'https://accounts.zoho.in/oauth/v2/auth',
          tokenUrl: 'https://accounts.zoho.in/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.in/books/v3'
        };
      case 'eu':
        return {
          authUrl: 'https://accounts.zoho.eu/oauth/v2/auth',
          tokenUrl: 'https://accounts.zoho.eu/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.eu/books/v3'
        };
      case 'com.au':
      case 'au':
        return {
          authUrl: 'https://accounts.zoho.com.au/oauth/v2/auth',
          tokenUrl: 'https://accounts.zoho.com.au/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.com.au/books/v3'
        };
      case 'jp':
        return {
          authUrl: 'https://accounts.zoho.jp/oauth/v2/auth',
          tokenUrl: 'https://accounts.zoho.jp/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.jp/books/v3'
        };
      case 'ca':
        return {
          authUrl: 'https://accounts.zohocloud.ca/oauth/v2/auth',
          tokenUrl: 'https://accounts.zohocloud.ca/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.ca/books/v3'
        };
      default:
        return {
          authUrl: 'https://accounts.zoho.com/oauth/v2/auth',
          tokenUrl: 'https://accounts.zoho.com/oauth/v2/token',
          apiUrl: 'https://www.zohoapis.com/books/v3'
        };
    }
  }

  // Generate OAuth 2.0 Authorization URL
  async getAuthorizationUrl(req = null) {
    const config = await db.getZohoConfig();
    const { authUrl } = this.getEndpoints(config.dc_region);

    let redirectUri = config.redirect_uri;
    if (req) {
      const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (host && (!redirectUri || redirectUri.includes('localhost'))) {
        redirectUri = `${protocol}://${host}/api/zoho/callback`;
      }
    }
    if (!redirectUri || redirectUri.includes('localhost')) {
      redirectUri = 'https://pettycash-pearl.vercel.app/api/zoho/callback';
    }

    const params = new URLSearchParams({
      scope: 'ZohoBooks.fullaccess.all',
      client_id: config.client_id || 'demo_client_id',
      response_type: 'code',
      redirect_uri: redirectUri,
      access_type: 'offline',
      prompt: 'consent'
    });
    return `${authUrl}?${params.toString()}`;
  }

  // Exchange Authorization Code for Access & Refresh Tokens
  async handleOAuthCallback(code, req = null) {
    const config = await db.getZohoConfig();
    const { tokenUrl } = this.getEndpoints(config.dc_region);

    let redirectUri = config.redirect_uri;
    if (req) {
      const protocol = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (host && (!redirectUri || redirectUri.includes('localhost'))) {
        redirectUri = `${protocol}://${host}/api/zoho/callback`;
      }
    }
    if (!redirectUri || redirectUri.includes('localhost')) {
      redirectUri = 'https://pettycash-pearl.vercel.app/api/zoho/callback';
    }

    if (config.mock_mode || !config.client_secret || config.client_secret.includes('dummy')) {
      console.log('🔄 [Zoho Mock] Simulating OAuth 2.0 token exchange for code:', code);
      const simulatedToken = 'mock_at_' + Math.random().toString(36).substring(2);
      const simulatedRefresh = 'mock_rt_' + Math.random().toString(36).substring(2);
      await db.updateZohoConfig({
        access_token: simulatedToken,
        refresh_token: simulatedRefresh,
        token_expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
        is_connected: true
      });
      await db.addSyncLog('oauth_connect', 'success', { simulated: true });
      return { success: true, message: 'Connected to Zoho Books (Simulated Sandbox)' };
    }

    try {
      const body = new URLSearchParams({
        code,
        client_id: config.client_id,
        client_secret: config.client_secret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      });
      const response = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Connection': 'close',
          'User-Agent': 'PettyCashPro/2.0'
        },
        body,
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      const { access_token, refresh_token, expires_in } = data;
      if (!access_token) {
        throw new Error(data.error_description || data.error || 'Failed to exchange token');
      }

      await db.updateZohoConfig({
        access_token,
        refresh_token: refresh_token || config.refresh_token,
        token_expires_at: new Date(Date.now() + (expires_in || 3600) * 1000).toISOString(),
        is_connected: true
      });

      await db.addSyncLog('oauth_connect', 'success', { expires_in });
      return { success: true, message: 'Successfully connected to Zoho Books' };
    } catch (err) {
      const errMsg = err.message;
      await db.addSyncLog('oauth_connect', 'failure', {}, errMsg);
      throw new Error(`Zoho OAuth Error: ${errMsg}`);
    }
  }

  // Ensure valid access token, auto-refreshing via refresh_token when necessary
  async getValidAccessToken(forceRefresh = false) {
    const config = await db.getZohoConfig();
    if (config.mock_mode) {
      return 'mock_token_valid';
    }

    const expiresAt = new Date(config.token_expires_at || 0).getTime();
    const isExpired = Date.now() > (expiresAt - 300000); // 5-minute safety buffer

    if (!forceRefresh && !isExpired && config.access_token) {
      return config.access_token;
    }

    // Deduplicate concurrent token refresh requests
    if (this._refreshPromise) {
      return await this._refreshPromise;
    }

    const now = Date.now();
    // Zoho rate-limits token refreshes; reuse recent token if refreshed within 45s
    if (!forceRefresh && this._lastRefreshSuccessTime && (now - this._lastRefreshSuccessTime < 45000)) {
      if (config.access_token) {
        return config.access_token;
      }
    }

    if (!forceRefresh && this._lastRefreshErrorTime && (now - this._lastRefreshErrorTime < 15000)) {
      if (config.access_token) {
        return config.access_token;
      }
    }

    const refreshToken = (config.refresh_token && !config.refresh_token.includes('demo_'))
      ? config.refresh_token
      : (process.env.ZOHO_REFRESH_TOKEN || '1000.70b3d3f7739447a1b5a16b1d535b0f94.860e4471704192a3fa442619dbd08417');
    const clientId = config.client_id || process.env.ZOHO_CLIENT_ID || '1000.BYLDNDDJMF36HIGK6ZJXGMMYILQ12O';
    const clientSecret = config.client_secret || process.env.ZOHO_CLIENT_SECRET || '834dd49f629f1e095f2858a71217add0571131bd70';

    if (!refreshToken) {
      throw new Error('No refresh token available. Reconnect Zoho Books via OAuth.');
    }

    const { tokenUrl } = this.getEndpoints(config.dc_region);

    this._refreshPromise = (async () => {
      try {
        const body = new URLSearchParams({
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'refresh_token'
        });
        const response = await fetch(tokenUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Connection': 'close',
            'User-Agent': 'PettyCashPro/2.0'
          },
          body,
          signal: AbortSignal.timeout(10000)
        });

        const data = await response.json();
        const { access_token, expires_in } = data;
        if (!access_token) {
          throw new Error(data.error_description || data.error || 'Refresh token response missing access_token');
        }

        this._lastRefreshSuccessTime = Date.now();
        this._lastRefreshErrorTime = null;
        await db.updateZohoConfig({
          access_token,
          refresh_token: refreshToken,
          token_expires_at: new Date(Date.now() + (expires_in || 3600) * 1000).toISOString()
        });

        return access_token;
      } catch (err) {
        this._lastRefreshErrorTime = Date.now();
        const errMsg = err.message;
        await db.addSyncLog('token_refresh', 'failure', {}, errMsg);
        throw new Error(`Failed to refresh Zoho Books token: ${errMsg}`);
      } finally {
        this._refreshPromise = null;
      }
    })();

    return await this._refreshPromise;
  }

  // Make authenticated API request to Zoho Books with auto-refresh on 401/unauthorized
  async makeApiRequest(endpoint, method = 'GET', data = null, customParams = {}, retryCount = 0) {
    const config = await db.getZohoConfig();

    if (config.mock_mode) {
      return this.handleMockApiRequest(endpoint, method, data, customParams);
    }

    const token = await this.getValidAccessToken();
    const { apiUrl } = this.getEndpoints(config.dc_region);

    const queryParams = new URLSearchParams({
      organization_id: config.organization_id || process.env.ZOHO_ORG_ID || '771750431',
      ...customParams
    });
    const url = `${apiUrl}${endpoint}?${queryParams.toString()}`;

    const headers = {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      'Connection': 'close',
      'User-Agent': 'PettyCashPro/2.0'
    };

    const options = {
      method,
      headers,
      signal: AbortSignal.timeout(15000)
    };
    if (data && method !== 'GET' && method !== 'HEAD') {
      options.body = typeof data === 'string' ? data : JSON.stringify(data);
    }

    try {
      const response = await fetch(url, options);
      const resData = await response.json().catch(() => ({}));

      if (!response.ok || (resData.code !== undefined && resData.code !== 0)) {
        const status = response.status;
        const errCode = resData.code;
        const errMsg = resData.message || `HTTP ${status}`;

        // Auto-retry once on 401 or Zoho auth error codes 57 / 14
        if (
          retryCount === 0 &&
          (status === 401 ||
            errCode === 57 ||
            errCode === 14 ||
            errMsg?.toLowerCase().includes('not authorized') ||
            errMsg?.toLowerCase().includes('token'))
        ) {
          console.warn(`🔄 Zoho API unauthorized/expired on [${endpoint}]. Force-refreshing token and retrying...`);
          try {
            await this.getValidAccessToken(true);
            return await this.makeApiRequest(endpoint, method, data, customParams, 1);
          } catch (refreshErr) {
            console.error('Failed to auto-refresh token after 401:', refreshErr.message);
          }
        }

        throw new Error(`Zoho Books API Error [${endpoint}]: ${errMsg}`);
      }
      return resData;
    } catch (err) {
      const errMsg = err.message || '';
      if (
        retryCount === 0 &&
        (errMsg.toLowerCase().includes('not authorized') ||
          errMsg.toLowerCase().includes('invalid_token') ||
          errMsg.toLowerCase().includes('token expired') ||
          errMsg.includes('code 57') ||
          errMsg.includes('code: 57'))
      ) {
        console.warn(`🔄 Zoho API auth notice on [${endpoint}]. Retrying with fresh token...`);
        try {
          await this.getValidAccessToken(true);
          return await this.makeApiRequest(endpoint, method, data, customParams, 1);
        } catch (refreshErr) {
          console.error('Failed to auto-refresh token after error:', refreshErr.message);
        }
      }
      throw err;
    }
  }

  // Full-fidelity Mock / Sandbox API simulation (supports COA, Projects, Contacts, Expenses, Journals)
  async handleMockApiRequest(endpoint, method, data = null, customParams = {}) {
    if (endpoint.startsWith('/chartofaccounts')) {
      if (method === 'GET') {
        const accounts = await db.getZohoAccounts();
        const match = endpoint.match(/\/chartofaccounts\/(.+)/);
        if (match && match[1]) {
          const accId = match[1];
          const acc = accounts.find(a => String(a.account_id) === String(accId));
          if (acc) {
            const bal = acc.current_balance !== undefined ? parseFloat(acc.current_balance) : 100;
            return {
              code: 0,
              chart_of_account: {
                ...acc,
                closing_balance: Math.abs(bal),
                isdebit: bal >= 0
              }
            };
          }
          return { code: 1002, message: 'Account not found' };
        }

        return {
          code: 0,
          chartofaccounts: accounts.map(a => ({
            ...a,
            current_balance: a.current_balance !== undefined ? a.current_balance : 100
          }))
        };
      }
      if (method === 'POST') {
        const newAcc = {
          account_id: 'acc-pc-' + Math.floor(100 + Math.random() * 900),
          account_name: data.account_name,
          account_code: data.account_code || '1010-99',
          account_type: data.account_type || 'cash',
          current_balance: 0
        };
        const current = await db.getZohoAccounts();
        current.push(newAcc);
        await db.setZohoAccounts(current);
        return { code: 0, chart_of_account: newAcc };
      }
    }

    if (endpoint.startsWith('/projects')) {
      const projects = await db.getZohoProjects();
      return { code: 0, projects };
    }

    if (endpoint.startsWith('/contacts')) {
      const contacts = await db.getZohoContacts();
      return { code: 0, contacts };
    }

    if (endpoint.startsWith('/expenses')) {
      if (method === 'GET') {
        // Return empty list for duplicate check or single check
        const singleMatch = endpoint.match(/\/expenses\/(.+)/);
        if (singleMatch && singleMatch[1]) {
          return {
            code: 0,
            expense: {
              expense_id: singleMatch[1],
              status: 'non-billable'
            }
          };
        }
        return { code: 0, expenses: [] };
      }
      if (method === 'POST') {
        const expId = 'mock-zoho-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
        const expNum = 'MOCK-' + String(Math.floor(1000 + Math.random() * 9000));

        // Update mock paid-through account balance so sandbox balances reflect synced expenses
        if (data?.paid_through_account_id && data?.amount) {
          const accounts = await db.getZohoAccounts();
          const idx = accounts.findIndex(a => String(a.account_id) === String(data.paid_through_account_id));
          if (idx >= 0) {
            const cur = parseFloat(accounts[idx].current_balance ?? 0);
            accounts[idx].current_balance = Number((cur - parseFloat(data.amount)).toFixed(3));
            await db.setZohoAccounts(accounts);
          }
          // Invalidate cached balance for this account
          if (this._balanceCache) delete this._balanceCache[data.paid_through_account_id];
        }

        return {
          code: 0,
          expense: {
            expense_id: expId,
            expense_number: expNum,
            ...data
          }
        };
      }
      if (method === 'PUT') {
        return { code: 0, message: 'Mock expense updated successfully in Zoho Books' };
      }
      if (method === 'DELETE') {
        return { code: 0, message: 'Mock expense deleted successfully in Zoho Books' };
      }
    }

    if (endpoint.startsWith('/journals')) {
      if (method === 'POST') {
        const jId = 'jn-' + Math.floor(800000 + Math.random() * 100000);
        const jNum = 'JRN-' + new Date().getFullYear() + '-' + String(Math.floor(1000 + Math.random() * 9000));
        return { code: 0, journal: { journal_id: jId, journal_number: jNum, ...data } };
      }
      return { code: 0, message: 'Mock journal response success' };
    }

    return { code: 0, message: 'Mock response success' };
  }

  // Sync Chart of Accounts (READ-ONLY reference data + live Zoho closing balances)
  async syncChartOfAccounts() {
    try {
      const response = await this.makeApiRequest('/chartofaccounts', 'GET');
      const rawAccounts = response.chartofaccounts || [];
      const mapped = rawAccounts.map(acc => ({
        account_id: acc.account_id,
        account_name: acc.account_name,
        account_code: acc.account_code || '',
        account_type: acc.account_type,
        is_active: acc.is_active !== false,
        current_balance: acc.current_balance !== undefined ? acc.current_balance : (acc.balance !== undefined ? acc.balance : 0),
        last_synced: new Date().toISOString()
      }));

      await db.setZohoAccounts(mapped);

      // Refresh each employee's official Zoho closing balance (never touches local unexported drafts!)
      try {
        const employees = await db.getRawEmployees();
        for (const emp of employees) {
          if (emp.petty_cash_account_id) {
            const accMatch = rawAccounts.find(a => String(a.account_id) === String(emp.petty_cash_account_id));
            if (
              accMatch &&
              (accMatch.closing_balance !== undefined ||
                accMatch.bcy_closing_balance !== undefined ||
                accMatch.current_balance !== undefined)
            ) {
              const rawBal = parseFloat(accMatch.closing_balance ?? accMatch.bcy_closing_balance ?? accMatch.current_balance ?? 0);
              const bal = (accMatch.isdebit === false && rawBal > 0) ? -rawBal : rawBal;
              if (!this._balanceCache) this._balanceCache = {};
              this._balanceCache[emp.petty_cash_account_id] = { balance: bal, timestamp: Date.now() };
              await db.updateEmployeeZohoBalance(emp.id, bal);
            } else {
              const liveBal = await this.getPettyCashBalance(emp.petty_cash_account_id, true);
              if (typeof liveBal === 'number') {
                await db.updateEmployeeZohoBalance(emp.id, liveBal);
              }
            }
          }
        }
      } catch (empSyncErr) {
        console.warn('Notice updating employee Zoho balances during COA sync:', empSyncErr.message);
      }

      await db.addSyncLog('coa_sync', 'success', { count: mapped.length });
      return mapped;
    } catch (err) {
      await db.addSyncLog('coa_sync', 'failure', {}, err.message);
      throw err;
    }
  }

  // Fetch live closing balance for a specific Zoho petty cash account (cached 2 min to prevent rate limits)
  async getPettyCashBalance(accountId, forceRefresh = false) {
    if (!accountId) return null;
    if (!this._balanceCache) this._balanceCache = {};
    const cached = this._balanceCache[accountId];
    if (!forceRefresh && cached && (Date.now() - cached.timestamp < 120000)) {
      return cached.balance;
    }

    try {
      const response = await this.makeApiRequest(`/chartofaccounts/${accountId}`, 'GET');
      if (response && response.chart_of_account) {
        const coa = response.chart_of_account;
        if (coa.closing_balance !== undefined || coa.bcy_closing_balance !== undefined) {
          const rawBal = parseFloat(coa.closing_balance ?? coa.bcy_closing_balance ?? 0);
          const bal = (coa.isdebit === false && rawBal > 0) ? -rawBal : rawBal;
          this._balanceCache[accountId] = { balance: bal, timestamp: Date.now() };
          return bal;
        }
      }
      return cached ? cached.balance : null;
    } catch (err) {
      console.warn(`Notice on live balance fetch for ${accountId}:`, err.message);
      return cached ? cached.balance : null;
    }
  }

  // Sync Projects (READ-ONLY reference data)
  async syncProjects() {
    try {
      const response = await this.makeApiRequest('/projects', 'GET', null, { per_page: 200 });
      const rawProjects = response.projects || [];
      const mapped = rawProjects.map(proj => ({
        project_id: proj.project_id,
        project_name: proj.project_name,
        project_code: proj.project_code || '',
        customer_id: proj.customer_id || null,
        customer_name: proj.customer_name || '',
        status: proj.status || 'active',
        last_synced: new Date().toISOString()
      }));

      mapped.sort((a, b) => (a.project_name || '').localeCompare(b.project_name || ''));

      await db.setZohoProjects(mapped);
      await db.addSyncLog('projects_sync', 'success', { count: mapped.length });
      return mapped;
    } catch (err) {
      await db.addSyncLog('projects_sync', 'failure', {}, err.message);
      throw err;
    }
  }

  // Sync Contacts (READ-ONLY reference data)
  async syncContacts() {
    try {
      const response = await this.makeApiRequest('/contacts', 'GET');
      const rawContacts = response.contacts || [];
      const mapped = rawContacts.map(c => ({
        contact_id: c.contact_id,
        contact_name: c.contact_name,
        contact_type: c.contact_type || 'customer',
        company_name: c.company_name || '',
        email: c.email || '',
        last_synced: new Date().toISOString()
      }));

      await db.setZohoContacts(mapped);
      await db.addSyncLog('contacts_sync', 'success', { count: mapped.length });
      return mapped;
    } catch (err) {
      await db.addSyncLog('contacts_sync', 'failure', {}, err.message);
      throw err;
    }
  }

  // Explicit Admin-only reconciliation: verifies ONLY already-exported expenses against Zoho Books.
  // NEVER touches local drafts, NEVER imports unrelated Zoho expenses, NEVER auto-deletes unexported records.
  async reconcileExportedExpenses() {
    const allExpenses = await db.getExpenses({ is_exported: true });
    const exportedWithZohoId = allExpenses.filter(e => e.is_exported && e.zoho_journal_id);
    const verified = [];
    const missingInZoho = [];
    const errors = [];

    for (const exp of exportedWithZohoId) {
      try {
        const res = await this.makeApiRequest(`/expenses/${exp.zoho_journal_id}`, 'GET');
        if (res && res.expense) {
          verified.push({ id: exp.id, zoho_journal_id: exp.zoho_journal_id });
        } else {
          missingInZoho.push({
            id: exp.id,
            description: exp.description,
            amount: exp.amount,
            expense_date: exp.expense_date,
            zoho_journal_id: exp.zoho_journal_id
          });
        }
      } catch (err) {
        const msg = (err.message || '').toLowerCase();
        if (msg.includes('does not exist') || msg.includes('not found') || msg.includes('1002') || msg.includes('404')) {
          missingInZoho.push({
            id: exp.id,
            description: exp.description,
            amount: exp.amount,
            expense_date: exp.expense_date,
            zoho_journal_id: exp.zoho_journal_id
          });
        } else {
          errors.push({ id: exp.id, error: err.message });
        }
      }
      await new Promise(r => setTimeout(r, 120));
    }

    const summary = {
      checked: exportedWithZohoId.length,
      verified_count: verified.length,
      missing_in_zoho_count: missingInZoho.length,
      missing_in_zoho: missingInZoho,
      errors
    };
    await db.addSyncLog('reconcile_exported', errors.length ? 'warning' : 'success', summary);
    return summary;
  }

  // Resolve and ensure an employee has a valid Zoho Petty Cash Account ID
  async resolveEmployeePettyCashAccount(employee) {
    let accountId = employee.petty_cash_account_id;
    if (!accountId || accountId === '3095712000009241002') {
      const accounts = await db.getZohoAccounts();
      const matched = (accounts || []).find(acc => {
        const accName = (acc.account_name || '').toLowerCase();
        const empName = (employee.name || '').toLowerCase();
        const empEmailPrefix = (employee.email || '').split('@')[0].toLowerCase();
        return (accName.includes(empName) || accName.includes(empEmailPrefix)) &&
          (accName.includes('petty') || accName.includes('cash') || acc.account_type === 'cash' || acc.account_type === 'other_current_asset');
      });

      if (matched) {
        accountId = matched.account_id;
        employee.petty_cash_account_id = matched.account_id;
        employee.petty_cash_account_name = matched.account_name;
        await db.saveEmployee(employee);
      } else if (employee.email === 'shaibani@company.com' || (employee.name && employee.name.toLowerCase().includes('shaibani'))) {
        accountId = '3095712000008522002';
        employee.petty_cash_account_id = '3095712000008522002';
        employee.petty_cash_account_name = 'Ibrahim AL Shaibani';
        await db.saveEmployee(employee);
      } else {
        throw new Error(`Employee "${employee.name}" does not have a linked Zoho Books Petty Cash Account. Assign one in Staff Accounts first.`);
      }
    }
    return accountId;
  }

  // Create dedicated Petty Cash Account for an Employee in Zoho Books
  async createEmployeePettyCashAccount(employee) {
    const accountName = `Petty Cash - ${employee.name}`;
    const accountCode = `PC-${employee.employee_code || Math.floor(100 + Math.random() * 900)}`;

    const payload = {
      account_name: accountName,
      account_code: accountCode,
      account_type: 'cash',
      description: `Dedicated employee petty cash float for ${employee.name} (${employee.employee_code})`
    };

    try {
      const response = await this.makeApiRequest('/chartofaccounts', 'POST', payload);
      const created = response.chart_of_account || response;
      await db.addSyncLog('create_petty_cash_account', 'success', {
        employee_id: employee.id,
        account_id: created.account_id,
        account_name: accountName
      });
      return created;
    } catch (err) {
      await db.addSyncLog('create_petty_cash_account', 'failure', { employee_id: employee.id }, err.message);
      throw err;
    }
  }

  // Build clean Zoho Books Expense API payload
  buildExpensePayload(expense, accountId, isUpdate = false) {
    const refNumber = expense.invoice_number && String(expense.invoice_number).trim()
      ? String(expense.invoice_number).trim()
      : (expense.id ? (String(expense.id).startsWith('PCA-') ? String(expense.id) : `PCA-${expense.id}`) : `PCA-${Date.now()}`);

    const payload = {
      account_id: expense.category_id || '3095712000000000460',
      paid_through_account_id: accountId,
      date: expense.expense_date,
      amount: parseFloat(expense.amount),
      description: expense.description || 'Petty cash purchase',
      reference_number: refNumber
    };
    if (expense.project_id) {
      payload.project_id = expense.project_id;
    } else if (isUpdate) {
      payload.project_id = '';
    }
    if (expense.customer_id) {
      payload.customer_id = expense.customer_id;
    } else if (isUpdate) {
      payload.customer_id = '';
    }
    return payload;
  }

  // Push Expense to Zoho Books (ONLY called during Export!)
  // Includes duplicate-prevention lookup when retrying a previously failed sync.
  async createExpenseJournal(expense, employee) {
    const accountId = await this.resolveEmployeePettyCashAccount(employee);
    const payload = this.buildExpensePayload(expense, accountId, false);

    // Duplicate-prevention guard on retry: if this expense previously failed (e.g. network timeout),
    // check whether Zoho already recorded it with the exact reference + date + amount + paid_through_account.
    if (expense.sync_status === 'failed' && payload.reference_number) {
      try {
        const searchRes = await this.makeApiRequest('/expenses', 'GET', null, {
          reference_number: payload.reference_number,
          paid_through_account_id: accountId
        });
        const existingMatch = (searchRes?.expenses || []).find(
          ze =>
            String(ze.date) === String(payload.date) &&
            Math.abs(parseFloat(ze.total || ze.bcy_total || 0) - payload.amount) < 0.001
        );
        if (existingMatch) {
          const matchedNumber =
            (existingMatch.custom_field_hash && existingMatch.custom_field_hash.cf_expenses_no) ||
            existingMatch.expense_number ||
            'N/A';
          await db.addSyncLog('expense_export_linked_existing', 'success', {
            expense_id: expense.id,
            zoho_expense_id: existingMatch.expense_id,
            zoho_expense_number: matchedNumber
          });
          return {
            zoho_journal_id: existingMatch.expense_id,
            zoho_journal_number: matchedNumber
          };
        }
      } catch {
        // Proceed to create if lookup is unsupported or fails
      }
    }

    try {
      const response = await this.makeApiRequest('/expenses', 'POST', payload);
      const zExpense = response.expense || response;
      const expenseId = zExpense.expense_id;
      if (!expenseId) {
        throw new Error('Zoho Books did not return an expense_id');
      }
      const expenseNumber =
        (zExpense.custom_field_hash && zExpense.custom_field_hash.cf_expenses_no) ||
        zExpense.expense_number ||
        'N/A';

      await db.addSyncLog('expense_export_sync', 'success', {
        expense_id: expense.id,
        zoho_expense_id: expenseId,
        zoho_expense_number: expenseNumber,
        amount: payload.amount
      });

      return {
        zoho_journal_id: expenseId,
        zoho_journal_number: expenseNumber
      };
    } catch (err) {
      console.warn(`Zoho expense sync failed for ${expense.id}: ${err.message}`);
      await db.addSyncLog('expense_export_sync', 'failure', { expense_id: expense.id, amount: payload.amount }, err.message);
      throw err;
    }
  }

  // Update existing Expense in Zoho Books (ONLY called when re-exporting a recalled & modified expense)
  async updateExpenseJournal(expense, employee) {
    if (!expense.zoho_journal_id) {
      return this.createExpenseJournal(expense, employee);
    }

    const accountId = await this.resolveEmployeePettyCashAccount(employee);
    const payload = this.buildExpensePayload(expense, accountId, true);

    try {
      await this.makeApiRequest(`/expenses/${expense.zoho_journal_id}`, 'PUT', payload);
      await db.addSyncLog('expense_export_update', 'success', {
        expense_id: expense.id,
        zoho_expense_id: expense.zoho_journal_id
      });
      return {
        zoho_journal_id: expense.zoho_journal_id,
        zoho_journal_number: expense.zoho_journal_number || 'N/A'
      };
    } catch (err) {
      const errMsg = (err.message || '').toLowerCase();
      // If deleted in Zoho Books, re-create cleanly
      if (errMsg.includes('does not exist') || errMsg.includes('not found') || errMsg.includes('1002') || errMsg.includes('404')) {
        return this.createExpenseJournal({ ...expense, zoho_journal_id: null }, employee);
      }
      await db.addSyncLog('expense_export_update', 'failure', { expense_id: expense.id }, err.message);
      throw err;
    }
  }

  // Delete Expense in Zoho Books (ONLY called for previously synced expenses)
  async deleteExpenseJournal(journalId) {
    if (!journalId) return true;
    try {
      await this.makeApiRequest(`/expenses/${journalId}`, 'DELETE');
      await db.addSyncLog('expense_delete', 'success', { zoho_expense_id: journalId });
      return true;
    } catch (err) {
      const errMsg = (err.message || '').toLowerCase();
      if (errMsg.includes('does not exist') || errMsg.includes('not found') || errMsg.includes('404') || errMsg.includes('1002')) {
        await db.addSyncLog('expense_delete', 'success', { zoho_expense_id: journalId, note: 'already deleted in Zoho' });
        return true;
      }
      await db.addSyncLog('expense_delete', 'failure', { zoho_expense_id: journalId }, err.message);
      throw err;
    }
  }
}

module.exports = new ZohoBooksService();
