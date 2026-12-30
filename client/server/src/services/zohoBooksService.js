const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

const { db, DEFAULT_COMPANY_ID } = require('../config/supabase');

class ZohoBooksService {
  constructor() {
    this._refreshPromises = new Map();
    this._lastRefreshSuccessTimes = new Map();
    this._lastRefreshErrorTimes = new Map();
    this._balanceCache = new Map();
  }

  // Map DC to Zoho OAuth & Books API endpoints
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

  encodeOAuthState(companyId) {
    return Buffer.from(JSON.stringify({ companyId: companyId || DEFAULT_COMPANY_ID, ts: Date.now() })).toString('base64url');
  }

  decodeOAuthState(stateParam) {
    if (!stateParam) return { companyId: DEFAULT_COMPANY_ID };
    try {
      const parsed = JSON.parse(Buffer.from(String(stateParam), 'base64url').toString('utf8'));
      return { companyId: parsed.companyId || DEFAULT_COMPANY_ID };
    } catch {
      return { companyId: DEFAULT_COMPANY_ID };
    }
  }

  resolveRedirectUri(config, req = null) {
    let redirectUri = config?.redirect_uri;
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
    return redirectUri;
  }

  // Generate OAuth 2.0 Authorization URL scoped to a specific company via state
  async getAuthorizationUrl(companyId = DEFAULT_COMPANY_ID, req = null) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (!config) throw new Error(`Company ${cid} not found`);

    const { authUrl } = this.getEndpoints(config.dc_region);
    const redirectUri = this.resolveRedirectUri(config, req);

    const params = new URLSearchParams({
      scope: 'ZohoBooks.fullaccess.all',
      client_id: config.client_id || 'demo_client_id',
      response_type: 'code',
      redirect_uri: redirectUri,
      access_type: 'offline',
      prompt: 'consent',
      state: this.encodeOAuthState(cid)
    });
    return `${authUrl}?${params.toString()}`;
  }

  // Exchange Authorization Code for Access & Refresh Tokens for a specific company
  async handleOAuthCallback(code, companyId = DEFAULT_COMPANY_ID, req = null) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (!config) throw new Error(`Company ${cid} not found`);

    const { tokenUrl } = this.getEndpoints(config.dc_region);
    const redirectUri = this.resolveRedirectUri(config, req);

    if (config.mock_mode || !config.client_secret || config.client_secret.includes('dummy')) {
      const simulatedToken = 'mock_at_' + Math.random().toString(36).substring(2);
      const simulatedRefresh = 'mock_rt_' + Math.random().toString(36).substring(2);
      await db.updateZohoConfig({
        access_token: simulatedToken,
        refresh_token: simulatedRefresh,
        token_expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
        is_connected: true
      }, cid);
      await db.addSyncLog('oauth_connect', 'success', { simulated: true, company_id: cid }, null, cid);
      return { success: true, companyId: cid, message: 'Connected to Zoho Books (Simulated Sandbox)' };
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
          'User-Agent': 'PettyCashPro/3.0'
        },
        body,
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      const { access_token, refresh_token, expires_in } = data;
      if (!access_token) {
        throw new Error(data.error_description || data.error || 'Failed to exchange token');
      }

      const tokenUpdates = {
        access_token,
        refresh_token: refresh_token || config.refresh_token,
        token_expires_at: new Date(Date.now() + (expires_in || 3600) * 1000).toISOString(),
        is_connected: true
      };

      await db.updateZohoConfig(tokenUpdates, cid);

      // Auto-discover Zoho Organization ID if not yet configured on this company
      if (!config.organization_id) {
        try {
          const orgs = await this.listOrganizations(cid);
          if (orgs.length > 0) {
            await db.updateZohoConfig({
              organization_id: String(orgs[0].organization_id),
              organization_name: orgs[0].name || config.organization_name
            }, cid);
          }
        } catch (orgErr) {
          console.warn(`Notice auto-discovering Zoho org for ${cid}:`, orgErr.message);
        }
      }

      await db.addSyncLog('oauth_connect', 'success', { expires_in, company_id: cid }, null, cid);
      return { success: true, companyId: cid, message: 'Successfully connected to Zoho Books' };
    } catch (err) {
      await db.addSyncLog('oauth_connect', 'failure', { company_id: cid }, err.message, cid);
      throw new Error(`Zoho OAuth Error: ${err.message}`);
    }
  }

  // Ensure valid access token for a specific company, auto-refreshing via that company's refresh_token
  async getValidAccessToken(companyId = DEFAULT_COMPANY_ID, forceRefresh = false) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (!config) throw new Error(`Company ${cid} configuration not found`);
    if (config.mock_mode) return 'mock_token_valid';

    const expiresAt = new Date(config.token_expires_at || 0).getTime();
    const isExpired = Date.now() > (expiresAt - 300000);

    if (!forceRefresh && !isExpired && config.access_token) {
      return config.access_token;
    }

    if (this._refreshPromises.has(cid)) {
      return await this._refreshPromises.get(cid);
    }

    const now = Date.now();
    const lastSuccess = this._lastRefreshSuccessTimes.get(cid);
    if (!forceRefresh && lastSuccess && (now - lastSuccess < 45000) && config.access_token) {
      return config.access_token;
    }

    const lastErr = this._lastRefreshErrorTimes.get(cid);
    if (!forceRefresh && lastErr && (now - lastErr < 15000) && config.access_token) {
      return config.access_token;
    }

    const refreshToken = config.refresh_token && !config.refresh_token.includes('demo_') ? config.refresh_token : '';
    const clientId = config.client_id || '';
    const clientSecret = config.client_secret || '';

    if (!refreshToken || !clientId || !clientSecret) {
      throw new Error(`Zoho Books is not authorized for this company. Connect OAuth 2.0 in Zoho Gateway.`);
    }

    const { tokenUrl } = this.getEndpoints(config.dc_region);

    const refreshPromise = (async () => {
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
            'User-Agent': 'PettyCashPro/3.0'
          },
          body,
          signal: AbortSignal.timeout(10000)
        });

        const data = await response.json();
        const { access_token, expires_in } = data;
        if (!access_token) {
          throw new Error(data.error_description || data.error || 'Refresh token response missing access_token');
        }

        this._lastRefreshSuccessTimes.set(cid, Date.now());
        this._lastRefreshErrorTimes.delete(cid);
        await db.updateZohoConfig({
          access_token,
          refresh_token: refreshToken,
          token_expires_at: new Date(Date.now() + (expires_in || 3600) * 1000).toISOString()
        }, cid);

        return access_token;
      } catch (err) {
        this._lastRefreshErrorTimes.set(cid, Date.now());
        await db.addSyncLog('token_refresh', 'failure', { company_id: cid }, err.message, cid);
        throw new Error(`Failed to refresh Zoho Books token: ${err.message}`);
      } finally {
        this._refreshPromises.delete(cid);
      }
    })();

    this._refreshPromises.set(cid, refreshPromise);
    return await refreshPromise;
  }

  // List Zoho Books Organizations accessible by this company's OAuth token
  async listOrganizations(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (!config) throw new Error(`Company ${cid} not found`);

    if (config.mock_mode) {
      return [
        {
          organization_id: config.organization_id || 'mock-org-001',
          name: config.organization_name || 'Sandbox Organization',
          currency_code: 'OMR',
          is_default_org: true
        }
      ];
    }

    const token = await this.getValidAccessToken(cid);
    const { apiUrl } = this.getEndpoints(config.dc_region);
    const response = await fetch(`${apiUrl}/organizations`, {
      method: 'GET',
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        'Content-Type': 'application/json',
        'Connection': 'close',
        'User-Agent': 'PettyCashPro/3.0'
      },
      signal: AbortSignal.timeout(12000)
    });
    const resData = await response.json().catch(() => ({}));
    if (!response.ok || (resData.code !== undefined && resData.code !== 0)) {
      throw new Error(resData.message || `HTTP ${response.status}`);
    }
    return resData.organizations || [];
  }

  // Make authenticated API request to Zoho Books for a specific company
  async makeApiRequest(companyId, endpoint, method = 'GET', data = null, customParams = {}, retryCount = 0) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (!config) throw new Error(`Company ${cid} not found`);

    if (config.mock_mode) {
      return this.handleMockApiRequest(cid, endpoint, method, data);
    }

    if (!config.organization_id) {
      throw new Error('Zoho Books Organization ID is not configured for this company. Set it in Zoho Gateway.');
    }

    const token = await this.getValidAccessToken(cid);
    const { apiUrl } = this.getEndpoints(config.dc_region);

    const queryParams = new URLSearchParams({
      organization_id: config.organization_id,
      ...customParams
    });
    const url = `${apiUrl}${endpoint}?${queryParams.toString()}`;

    const headers = {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      'Connection': 'close',
      'User-Agent': 'PettyCashPro/3.0'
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

        if (
          retryCount === 0 &&
          (status === 401 ||
            errCode === 57 ||
            errCode === 14 ||
            errMsg?.toLowerCase().includes('not authorized') ||
            errMsg?.toLowerCase().includes('token'))
        ) {
          try {
            await this.getValidAccessToken(cid, true);
            return await this.makeApiRequest(cid, endpoint, method, data, customParams, 1);
          } catch {}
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
          errMsg.includes('code 57'))
      ) {
        try {
          await this.getValidAccessToken(cid, true);
          return await this.makeApiRequest(cid, endpoint, method, data, customParams, 1);
        } catch {}
      }
      throw err;
    }
  }

  // Per-company Mock / Sandbox simulation
  async handleMockApiRequest(companyId, endpoint, method, data = null) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    if (endpoint.startsWith('/chartofaccounts')) {
      if (method === 'GET') {
        const accounts = await db.getZohoAccounts(cid);
        const match = endpoint.match(/\/chartofaccounts\/(.+)/);
        if (match && match[1]) {
          const acc = accounts.find(a => String(a.account_id) === String(match[1]));
          if (acc) {
            const bal = acc.current_balance !== undefined ? parseFloat(acc.current_balance) : 100;
            return {
              code: 0,
              chart_of_account: { ...acc, closing_balance: Math.abs(bal), isdebit: bal >= 0 }
            };
          }
          return { code: 1002, message: 'Account not found' };
        }
        return {
          code: 0,
          chartofaccounts: accounts.map(a => ({ ...a, current_balance: a.current_balance ?? 100 }))
        };
      }
      if (method === 'POST') {
        const newAcc = {
          company_id: cid,
          account_id: 'acc-pc-' + Math.floor(100 + Math.random() * 900),
          account_name: data.account_name,
          account_code: data.account_code || '1010-99',
          account_type: data.account_type || 'cash',
          current_balance: 0
        };
        const current = await db.getZohoAccounts(cid);
        current.push(newAcc);
        await db.setZohoAccounts(current, cid);
        return { code: 0, chart_of_account: newAcc };
      }
    }

    if (endpoint.startsWith('/projects')) {
      const projects = await db.getZohoProjects(cid);
      return { code: 0, projects };
    }

    if (endpoint.startsWith('/contacts')) {
      const contacts = await db.getZohoContacts(cid);
      return { code: 0, contacts };
    }

    if (endpoint.startsWith('/expenses')) {
      if (method === 'GET') {
        const singleMatch = endpoint.match(/\/expenses\/(.+)/);
        if (singleMatch && singleMatch[1]) {
          return { code: 0, expense: { expense_id: singleMatch[1], status: 'non-billable' } };
        }
        return { code: 0, expenses: [] };
      }
      if (method === 'POST') {
        const expId = 'mock-zoho-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
        const expNum = 'MOCK-' + String(Math.floor(1000 + Math.random() * 9000));
        if (data?.paid_through_account_id && data?.amount) {
          const accounts = await db.getZohoAccounts(cid);
          const idx = accounts.findIndex(a => String(a.account_id) === String(data.paid_through_account_id));
          if (idx >= 0) {
            const cur = parseFloat(accounts[idx].current_balance ?? 0);
            accounts[idx].current_balance = Number((cur - parseFloat(data.amount)).toFixed(3));
            await db.setZohoAccounts(accounts, cid);
          }
          this._balanceCache.delete(`${cid}:${data.paid_through_account_id}`);
        }
        return { code: 0, expense: { expense_id: expId, expense_number: expNum, ...data } };
      }
      if (method === 'PUT') return { code: 0, message: 'Mock expense updated' };
      if (method === 'DELETE') return { code: 0, message: 'Mock expense deleted' };
    }

    return { code: 0, message: 'Mock response success' };
  }

  // Sync Chart of Accounts for a specific company + auto-detect "Other Expenses" + refresh company staff balances
  async syncChartOfAccounts(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    try {
      const response = await this.makeApiRequest(cid, '/chartofaccounts', 'GET');
      const rawAccounts = response.chartofaccounts || [];
      const mapped = rawAccounts.map(acc => ({
        company_id: cid,
        account_id: String(acc.account_id),
        account_name: acc.account_name,
        account_code: acc.account_code || '',
        account_type: acc.account_type,
        is_active: acc.is_active !== false,
        current_balance: acc.current_balance !== undefined ? acc.current_balance : (acc.balance !== undefined ? acc.balance : 0),
        last_synced: new Date().toISOString()
      }));

      await db.setZohoAccounts(mapped, cid);

      // Auto-detect this company's "Other Expenses" account ID if not set
      const compConfig = await db.getZohoConfig(cid);
      const otherExpAcc =
        mapped.find(a => (a.account_type || '').toLowerCase() === 'expense' && (a.account_name || '').toLowerCase().trim() === 'other expenses') ||
        mapped.find(a => (a.account_type || '').toLowerCase() === 'expense' && (a.account_name || '').toLowerCase().includes('other expense'));
      if (otherExpAcc && (!compConfig?.default_expense_account_id || compConfig.default_expense_account_id !== otherExpAcc.account_id)) {
        await db.updateZohoConfig({
          default_expense_account_id: otherExpAcc.account_id,
          default_expense_account_name: otherExpAcc.account_name
        }, cid);
      }

      // Refresh live Zoho balances ONLY for employees belonging to this company
      // Note: Zoho's /chartofaccounts list often returns current_balance=0 without closing_balance,
      // so only trust explicit closing_balance/bcy_closing_balance; otherwise fetch /chartofaccounts/{id}.
      try {
        const employees = await db.getRawEmployees(cid);
        for (const emp of employees) {
          if (emp.petty_cash_account_id) {
            const accMatch = rawAccounts.find(a => String(a.account_id) === String(emp.petty_cash_account_id));
            if (
              accMatch &&
              (accMatch.closing_balance !== undefined || accMatch.bcy_closing_balance !== undefined)
            ) {
              const rawBal = parseFloat(accMatch.closing_balance ?? accMatch.bcy_closing_balance ?? 0);
              const bal = (accMatch.isdebit === false && rawBal > 0) ? -rawBal : rawBal;
              this._balanceCache.set(`${cid}:${emp.petty_cash_account_id}`, { balance: bal, timestamp: Date.now() });
              await db.updateEmployeeZohoBalance(emp.id, bal);
            } else {
              const liveBal = await this.getPettyCashBalance(cid, emp.petty_cash_account_id, true);
              if (typeof liveBal === 'number') {
                await db.updateEmployeeZohoBalance(emp.id, liveBal);
              }
            }
          }
        }
      } catch (empSyncErr) {
        console.warn(`Notice updating staff Zoho balances for ${cid}:`, empSyncErr.message);
      }

      await db.addSyncLog('coa_sync', 'success', { count: mapped.length, company_id: cid }, null, cid);
      return mapped;
    } catch (err) {
      await db.addSyncLog('coa_sync', 'failure', { company_id: cid }, err.message, cid);
      throw err;
    }
  }

  // Fetch live closing balance for a specific company's Zoho petty cash account
  async getPettyCashBalance(companyId, accountId, forceRefresh = false) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    if (!accountId) return null;
    const cacheKey = `${cid}:${accountId}`;
    const cached = this._balanceCache.get(cacheKey);
    if (!forceRefresh && cached && (Date.now() - cached.timestamp < 120000)) {
      return cached.balance;
    }

    try {
      const response = await this.makeApiRequest(cid, `/chartofaccounts/${accountId}`, 'GET');
      if (response && response.chart_of_account) {
        const coa = response.chart_of_account;
        const rawCandidate =
          coa.closing_balance !== undefined && coa.closing_balance !== ''
            ? coa.closing_balance
            : (coa.bcy_closing_balance !== undefined && coa.bcy_closing_balance !== ''
                ? coa.bcy_closing_balance
                : (coa.current_balance !== undefined && coa.current_balance !== '' ? coa.current_balance : undefined));
        if (rawCandidate !== undefined) {
          const rawBal = parseFloat(String(rawCandidate).replace(/,/g, ''));
          if (!isNaN(rawBal)) {
            const bal = (coa.isdebit === false && rawBal > 0) ? -rawBal : rawBal;
            this._balanceCache.set(cacheKey, { balance: bal, timestamp: Date.now() });
            return bal;
          }
        }
      }
      return cached ? cached.balance : null;
    } catch (err) {
      console.warn(`Notice on live balance fetch for ${cid}/${accountId}:`, err.message);
      return cached ? cached.balance : null;
    }
  }

  // Sync ONLY Active Projects for a specific company (paginated, excludes inactive projects)
  async syncProjects(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    try {
      const allRawProjects = [];
      for (let page = 1; page <= 5; page++) {
        const response = await this.makeApiRequest(cid, '/projects', 'GET', null, {
          filter_by: 'Status.Active',
          per_page: 200,
          page
        });
        const batch = response.projects || [];
        allRawProjects.push(...batch);
        if (!response.page_context?.has_more_page || batch.length === 0) {
          break;
        }
      }

      const activeProjects = allRawProjects.filter(
        proj => String(proj.status || '').toLowerCase() === 'active'
      );

      const mapped = activeProjects.map(proj => ({
        company_id: cid,
        project_id: String(proj.project_id),
        project_name: proj.project_name,
        project_code: proj.project_code || '',
        customer_id: proj.customer_id || null,
        customer_name: proj.customer_name || '',
        status: 'active',
        last_synced: new Date().toISOString()
      }));

      mapped.sort((a, b) => (a.project_name || '').localeCompare(b.project_name || ''));

      await db.setZohoProjects(mapped, cid);
      await db.addSyncLog('projects_sync', 'success', { count: mapped.length, active_only: true, company_id: cid }, null, cid);
      return mapped;
    } catch (err) {
      await db.addSyncLog('projects_sync', 'failure', { company_id: cid }, err.message, cid);
      throw err;
    }
  }

  // Sync Contacts for a specific company
  async syncContacts(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    try {
      const response = await this.makeApiRequest(cid, '/contacts', 'GET');
      const rawContacts = response.contacts || [];
      const mapped = rawContacts.map(c => ({
        company_id: cid,
        contact_id: String(c.contact_id),
        contact_name: c.contact_name,
        contact_type: c.contact_type || 'customer',
        company_name: c.company_name || '',
        email: c.email || '',
        last_synced: new Date().toISOString()
      }));

      await db.setZohoContacts(mapped, cid);
      await db.addSyncLog('contacts_sync', 'success', { count: mapped.length, company_id: cid }, null, cid);
      return mapped;
    } catch (err) {
      await db.addSyncLog('contacts_sync', 'failure', { company_id: cid }, err.message, cid);
      throw err;
    }
  }

  // Verify already-exported expenses for a specific company against its Zoho Books org
  async reconcileExportedExpenses(companyId = DEFAULT_COMPANY_ID) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const allExpenses = await db.getExpenses({ company_id: cid, is_exported: true });
    const exportedWithZohoId = allExpenses.filter(e => e.is_exported && e.zoho_journal_id);
    const verified = [];
    const missingInZoho = [];
    const errors = [];

    for (const exp of exportedWithZohoId) {
      try {
        const res = await this.makeApiRequest(cid, `/expenses/${exp.zoho_journal_id}`, 'GET');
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
      company_id: cid,
      checked: exportedWithZohoId.length,
      verified_count: verified.length,
      missing_in_zoho_count: missingInZoho.length,
      missing_in_zoho: missingInZoho,
      errors
    };
    await db.addSyncLog('reconcile_exported', errors.length ? 'warning' : 'success', summary, null, cid);
    return summary;
  }

  async resolveEmployeePettyCashAccount(companyId, employee) {
    const cid = companyId || employee?.company_id || DEFAULT_COMPANY_ID;
    let accountId = employee.petty_cash_account_id;
    if (!accountId || accountId === '3095712000009241002') {
      const accounts = await db.getZohoAccounts(cid);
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
      } else {
        throw new Error(`Employee "${employee.name}" does not have a linked Zoho Books Petty Cash Account in this company. Assign one in Staff Accounts first.`);
      }
    }
    return accountId;
  }

  async resolveDefaultExpenseAccountId(companyId) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    const config = await db.getZohoConfig(cid);
    if (config?.default_expense_account_id) {
      return {
        account_id: config.default_expense_account_id,
        account_name: config.default_expense_account_name || 'Other Expenses'
      };
    }
    const accounts = await db.getZohoAccounts(cid);
    const otherAcc =
      (accounts || []).find(a => (a.account_type || '').toLowerCase() === 'expense' && (a.account_name || '').toLowerCase().trim() === 'other expenses') ||
      (accounts || []).find(a => (a.account_type || '').toLowerCase() === 'expense' && (a.account_name || '').toLowerCase().includes('other expense')) ||
      (accounts || []).find(a => (a.account_type || '').toLowerCase() === 'expense');

    if (otherAcc) {
      await db.updateZohoConfig({
        default_expense_account_id: otherAcc.account_id,
        default_expense_account_name: otherAcc.account_name
      }, cid);
      return { account_id: otherAcc.account_id, account_name: otherAcc.account_name };
    }
    return {
      account_id: cid === DEFAULT_COMPANY_ID ? '3095712000000000460' : '',
      account_name: 'Other Expenses'
    };
  }

  async createEmployeePettyCashAccount(companyId, employee) {
    const cid = companyId || employee?.company_id || DEFAULT_COMPANY_ID;
    const accountName = `Petty Cash - ${employee.name}`;
    const accountCode = `PC-${employee.employee_code || Math.floor(100 + Math.random() * 900)}`;

    const payload = {
      account_name: accountName,
      account_code: accountCode,
      account_type: 'cash',
      description: `Dedicated employee petty cash float for ${employee.name} (${employee.employee_code})`
    };

    try {
      const response = await this.makeApiRequest(cid, '/chartofaccounts', 'POST', payload);
      const created = response.chart_of_account || response;
      await db.addSyncLog('create_petty_cash_account', 'success', {
        employee_id: employee.id,
        account_id: created.account_id,
        account_name: accountName
      }, null, cid);
      return created;
    } catch (err) {
      await db.addSyncLog('create_petty_cash_account', 'failure', { employee_id: employee.id }, err.message, cid);
      throw err;
    }
  }

  async buildExpensePayload(companyId, expense, accountId, isUpdate = false) {
    const cid = companyId || expense?.company_id || DEFAULT_COMPANY_ID;
    const defaultExpAcc = await this.resolveDefaultExpenseAccountId(cid);
    const expenseAccountId = defaultExpAcc.account_id || expense.category_id;
    if (!expenseAccountId) {
      throw new Error('Default "Other Expenses" account ID is missing for this company. Refresh Reference Data in Zoho Gateway first.');
    }

    const refNumber = expense.invoice_number && String(expense.invoice_number).trim()
      ? String(expense.invoice_number).trim()
      : (expense.id ? (String(expense.id).startsWith('PCA-') ? String(expense.id) : `PCA-${expense.id}`) : `PCA-${Date.now()}`);

    const payload = {
      account_id: expenseAccountId,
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
  async createExpenseJournal(companyId, expense, employee) {
    const cid = companyId || expense?.company_id || DEFAULT_COMPANY_ID;
    const accountId = await this.resolveEmployeePettyCashAccount(cid, employee);
    const payload = await this.buildExpensePayload(cid, expense, accountId, false);

    if (expense.sync_status === 'failed' && payload.reference_number) {
      try {
        const searchRes = await this.makeApiRequest(cid, '/expenses', 'GET', null, {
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
          }, null, cid);
          return {
            zoho_journal_id: existingMatch.expense_id,
            zoho_journal_number: matchedNumber
          };
        }
      } catch {}
    }

    try {
      const response = await this.makeApiRequest(cid, '/expenses', 'POST', payload);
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
      }, null, cid);

      return {
        zoho_journal_id: expenseId,
        zoho_journal_number: expenseNumber
      };
    } catch (err) {
      await db.addSyncLog('expense_export_sync', 'failure', { expense_id: expense.id, amount: payload.amount }, err.message, cid);
      throw err;
    }
  }

  async updateExpenseJournal(companyId, expense, employee) {
    const cid = companyId || expense?.company_id || DEFAULT_COMPANY_ID;
    if (!expense.zoho_journal_id) {
      return this.createExpenseJournal(cid, expense, employee);
    }

    const accountId = await this.resolveEmployeePettyCashAccount(cid, employee);
    const payload = await this.buildExpensePayload(cid, expense, accountId, true);

    try {
      await this.makeApiRequest(cid, `/expenses/${expense.zoho_journal_id}`, 'PUT', payload);
      await db.addSyncLog('expense_export_update', 'success', {
        expense_id: expense.id,
        zoho_expense_id: expense.zoho_journal_id
      }, null, cid);
      return {
        zoho_journal_id: expense.zoho_journal_id,
        zoho_journal_number: expense.zoho_journal_number || 'N/A'
      };
    } catch (err) {
      const errMsg = (err.message || '').toLowerCase();
      if (errMsg.includes('does not exist') || errMsg.includes('not found') || errMsg.includes('1002') || errMsg.includes('404')) {
        return this.createExpenseJournal(cid, { ...expense, zoho_journal_id: null }, employee);
      }
      await db.addSyncLog('expense_export_update', 'failure', { expense_id: expense.id }, err.message, cid);
      throw err;
    }
  }

  async deleteExpenseJournal(companyId, journalId) {
    const cid = companyId || DEFAULT_COMPANY_ID;
    if (!journalId) return true;
    try {
      await this.makeApiRequest(cid, `/expenses/${journalId}`, 'DELETE');
      await db.addSyncLog('expense_delete', 'success', { zoho_expense_id: journalId }, null, cid);
      return true;
    } catch (err) {
      const errMsg = (err.message || '').toLowerCase();
      if (errMsg.includes('does not exist') || errMsg.includes('not found') || errMsg.includes('404') || errMsg.includes('1002')) {
        await db.addSyncLog('expense_delete', 'success', { zoho_expense_id: journalId, note: 'already deleted in Zoho' }, null, cid);
        return true;
      }
      await db.addSyncLog('expense_delete', 'failure', { zoho_expense_id: journalId }, err.message, cid);
      throw err;
    }
  }
}

module.exports = new ZohoBooksService();
