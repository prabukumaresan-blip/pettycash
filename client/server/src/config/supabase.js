const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
// Multi-path dotenv loader if environment variables are not pre-injected
if (!process.env.SUPABASE_URL) {
  const envPaths = [
    path.resolve(__dirname, '../../.env'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'server/.env'),
    path.resolve(process.cwd(), 'client/server/.env')
  ];
  for (const envPath of envPaths) {
    try {
      if (fs.existsSync(/*turbopackIgnore: true*/ envPath)) {
        require('dotenv').config({ path: envPath });
      }
    } catch {}
  }
}

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  '';
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

let supabase = null;
let isLiveSupabase = false;
let checkPromise = null;
let lastCheckTime = 0;
let lastFailTime = 0;
let lastSupabaseError = null;
const FAIL_COOLDOWN = 15 * 1000; // 15 seconds backoff so cold-start blips recover immediately

async function ensureLiveSupabase() {
  if (isLiveSupabase) return true;
  if (!supabase) {
    lastSupabaseError = 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY not set in environment';
    return false;
  }
  const now = Date.now();
  if (lastFailTime && (now - lastFailTime < FAIL_COOLDOWN)) {
    return false;
  }
  if (checkPromise && (now - lastCheckTime < 10000)) {
    return await checkPromise;
  }
  lastCheckTime = now;

  checkPromise = (async () => {
    try {
      // 5000ms timeout to accommodate serverless cold starts and Supabase wake-up
      const pingPromise = supabase.from('employees').select('id').limit(1);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Supabase ping timeout (5000ms)')), 5000)
      );

      const res = await Promise.race([pingPromise, timeoutPromise]);
      if (res && !res.error) {
        isLiveSupabase = true;
        lastSupabaseError = null;
        return true;
      }
      isLiveSupabase = false;
      lastFailTime = Date.now();
      lastSupabaseError = res?.error?.message || 'Unknown Supabase query error';
      console.warn('⚠️ Supabase ping error:', lastSupabaseError);
      return false;
    } catch (err) {
      isLiveSupabase = false;
      lastFailTime = Date.now();
      lastSupabaseError = err.message || 'Supabase unreachable';
      console.warn('⚠️ Supabase ping exception:', lastSupabaseError);
      return false;
    } finally {
      checkPromise = null;
    }
  })();

  return await checkPromise;
}

if (SUPABASE_URL && SUPABASE_KEY && !SUPABASE_URL.includes('your-supabase')) {
  try {
    supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
    ensureLiveSupabase();
  } catch (err) {
    console.warn('⚠️ Could not initialize Supabase client:', err.message);
  }
} else {
  console.log('ℹ️ Running in Supabase Local Store Mode. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env to connect to live PostgreSQL.');
}

// Local data storage path with fallback to bundled data-store
let defaultBundledJson = null;
try {
  defaultBundledJson = require('../../data-store.json');
} catch {}

const candidateBundledPaths = [
  path.resolve(__dirname, '../../data-store.json'),
  path.resolve(__dirname, '../../../data-store.json'),
  path.resolve(process.cwd(), 'server/data-store.json'),
  path.resolve(process.cwd(), 'client/server/data-store.json'),
  path.resolve(process.cwd(), 'data-store.json')
];
const BUNDLED_DB_FILE = candidateBundledPaths.find(p => fs.existsSync(/*turbopackIgnore: true*/ p)) || candidateBundledPaths[0];

const DB_FILE = process.env.VERCEL === '1'
  ? path.join('/tmp', 'data-store.json')
  : (fs.existsSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE) ? BUNDLED_DB_FILE : path.join('/tmp', 'data-store.json'));

const initialSeedData = {
  zoho_config: {
    id: 1,
    client_id: process.env.ZOHO_CLIENT_ID || '1000.BYLDNDDJMF36HIGK6ZJXGMMYILQ12O',
    client_secret: process.env.ZOHO_CLIENT_SECRET || '834dd49f629f1e095f2858a71217add0571131bd70',
    redirect_uri: process.env.ZOHO_REDIRECT_URI || 'https://pettycash-pearl.vercel.app/api/zoho/callback',
    access_token: '1000.37c17b6d6392ec9d9eb5bc267639ee1d.17f99b72a0567184b754bc53248c5e84',
    refresh_token: process.env.ZOHO_REFRESH_TOKEN || '1000.70b3d3f7739447a1b5a16b1d535b0f94.860e4471704192a3fa442619dbd08417',
    token_expires_at: '2026-09-30T20:40:44.409Z',
    organization_id: process.env.ZOHO_ORG_ID || '771750431',
    organization_name: 'Bright Flowers Trading LLC',
    dc_region: 'com',
    is_connected: true,
    mock_mode: false,
    auto_sync_interval_mins: 15,
    default_expense_account_id: 'acc-exp-petty',
    default_expense_account_name: 'Petty Cash Purchases',
    last_sync_at: new Date().toISOString()
  },
  employees: [
    {
      id: 'emp-9fe07453',
      name: 'Kumaresan',
      email: 'kumaresan@company.com',
      employee_code: 'EMP-803',
      password: 'admin123',
      role: 'admin',
      initial_float: 203.732,
      current_balance: 203.732,
      department: 'Field Operations',
      default_project_id: null,
      default_project_name: null,
      petty_cash_account_id: '3095712000002049033',
      petty_cash_account_name: 'Kumaresan Petty Cash',
      is_active: true,
      created_at: '2026-09-30T20:00:54.188Z'
    },
    {
      id: 'emp-bbcdae95',
      name: 'Nihal',
      email: 'nihal@company.com',
      employee_code: 'EMP-502',
      password: 'emp123',
      role: 'employee',
      initial_float: 40.76,
      current_balance: 21.39,
      department: 'Field Operations',
      default_project_id: null,
      default_project_name: null,
      petty_cash_account_id: '3095712000001367590',
      petty_cash_account_name: 'Nihal Petty Cash',
      is_active: true,
      created_at: '2026-09-30T16:40:43.579Z'
    },
    {
      id: 'emp-1d2878bd',
      name: 'Ibrahim',
      email: 'ibrahim@company.com',
      employee_code: 'EMP-505',
      password: 'emp123',
      role: 'employee',
      initial_float: 1000,
      current_balance: 2493.069,
      department: 'Operations',
      default_project_id: null,
      default_project_name: null,
      petty_cash_account_id: '3095712000000075418',
      petty_cash_account_name: 'Ibrahim Petty Cash',
      is_active: true,
      created_at: '2026-10-22T14:37:08.458Z'
    },
    {
      id: 'emp-40f042c0',
      name: 'Azan',
      email: 'azan@company.com',
      employee_code: 'EMP-506',
      password: 'emp123',
      role: 'employee',
      initial_float: 1000,
      current_balance: 0,
      department: 'Field Operations',
      default_project_id: null,
      default_project_name: null,
      petty_cash_account_id: '3095712000008117458',
      petty_cash_account_name: 'Azzan Petty Cash',
      is_active: true,
      created_at: '2026-10-22T17:32:51.787Z'
    },
    {
      id: 'emp-shaibani',
      name: 'Ibrahim Shaibani',
      email: 'shaibani@company.com',
      employee_code: 'EMP-507',
      password: 'emp123',
      role: 'employee',
      initial_float: 104.709,
      current_balance: 104.709,
      department: 'Field Operations',
      default_project_id: null,
      default_project_name: null,
      petty_cash_account_id: '3095712000008522002',
      petty_cash_account_name: 'Ibrahim AL Shaibani',
      is_active: true,
      created_at: '2026-10-25T16:06:30.168Z'
    }
  ],
  zoho_accounts: [
    { account_id: 'acc-exp-petty', account_name: 'Petty Cash Purchases', account_code: '6000', account_type: 'expense' },
    { account_id: 'acc-exp-01', account_name: 'Travel & Local Conveyance', account_code: '6010', account_type: 'expense' },
    { account_id: 'acc-exp-02', account_name: 'Site Refreshments & Meals', account_code: '6020', account_type: 'expense' },
    { account_id: 'acc-exp-03', account_name: 'Office & Site Supplies', account_code: '6030', account_type: 'expense' },
    { account_id: 'acc-exp-04', account_name: 'Courier & Postage', account_code: '6040', account_type: 'expense' },
    { account_id: 'acc-exp-05', account_name: 'Emergency Repairs & Hardware', account_code: '6050', account_type: 'expense' },
    { account_id: 'acc-exp-06', account_name: 'Printing & Stationery', account_code: '6060', account_type: 'expense' },
    { account_id: 'acc-bank-main', account_name: 'Main Operating Bank Account', account_code: '1001', account_type: 'bank' }
  ],
  zoho_projects: [
    { project_id: 'proj-101', project_name: 'Metro Transit Hub Phase 2', project_code: 'PRJ-MTH', customer_id: 'cust-201', customer_name: 'City Infrastructure Corp', status: 'active' },
    { project_id: 'proj-102', project_name: 'Skyline Tower Renovations', project_code: 'PRJ-STR', customer_id: 'cust-202', customer_name: 'Apex Real Estate Partners', status: 'active' },
    { project_id: 'proj-103', project_name: 'Green Energy Solar Park', project_code: 'PRJ-GES', customer_id: 'cust-203', customer_name: 'TerraPower Solutions', status: 'active' },
    { project_id: 'proj-104', project_name: 'Internal Operations & Facilities', project_code: 'PRJ-INT', customer_id: null, customer_name: 'Internal', status: 'active' }
  ],
  zoho_contacts: [
    { contact_id: 'cust-201', contact_name: 'City Infrastructure Corp', contact_type: 'customer', company_name: 'City Infrastructure Corp', email: 'billing@cityinfra.gov' },
    { contact_id: 'cust-202', contact_name: 'Apex Real Estate Partners', contact_type: 'customer', company_name: 'Apex Real Estate', email: 'accounts@apexre.com' },
    { contact_id: 'cust-203', contact_name: 'TerraPower Solutions', contact_type: 'customer', company_name: 'TerraPower', email: 'finance@terrapower.com' },
    { contact_id: 'vend-301', contact_name: 'Shell Fuel Stations', contact_type: 'vendor', company_name: 'Shell Oil Co', email: 'commercial@shell.com' },
    { contact_id: 'vend-302', contact_name: 'Home Depot Supplies', contact_type: 'vendor', company_name: 'The Home Depot', email: 'pro@homedepot.com' },
    { contact_id: 'vend-303', contact_name: 'Uber For Business', contact_type: 'vendor', company_name: 'Uber Technologies', email: 'receipts@uber.com' }
  ],
  expenses: [
    {
        "id": "exp-9449014",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-03",
        "amount": 15.0,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Shifting of waste soil & garbage",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "01",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": null,
        "zoho_journal_id": "3095712000009449014",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-08T16:35:17+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9376001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-03",
        "amount": 6.4,
        "category_id": "3095712000000075884",
        "category_name": "Food Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "leakage repair work - lunch",
        "project_id": "3095712000002468180",
        "project_name": "44 - Landscaping Maintenance at Al Fayha Hotel",
        "customer_id": "3095712000000091001",
        "customer_name": "AL FEYHA TOURISM LLC",
        "invoice_number": "000809",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0830_0001.pdf",
        "zoho_journal_id": "3095712000009376001",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-03T15:50:30+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9367001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-02",
        "amount": 68.0,
        "category_id": "3095712000004940521",
        "category_name": "Employee Welfare",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Nihal's Daughter Tution fee",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "FR/27329273",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0831_0001.pdf",
        "zoho_journal_id": "3095712000009367001",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-03T09:20:46+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9358001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-02",
        "amount": 8.4,
        "category_id": "3095712000000075782",
        "category_name": "Purchase of Materials - Projects",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Fixing of pressure gauge - 01 nos",
        "project_id": "3095712000002468180",
        "project_name": "44 - Landscaping Maintenance at Al Fayha Hotel",
        "customer_id": "3095712000000091001",
        "customer_name": "AL FEYHA TOURISM LLC",
        "invoice_number": "IECITD-26-00724",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0832_0001.pdf",
        "zoho_journal_id": "3095712000009358001",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-02T12:04:39+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9348003",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-02",
        "amount": 29.925,
        "category_id": "3095712000000000457",
        "category_name": "Repairs and Maintenance",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Repair of filter leakage",
        "project_id": "3095712000002468180",
        "project_name": "44 - Landscaping Maintenance at Al Fayha Hotel",
        "customer_id": "3095712000000091001",
        "customer_name": "AL FEYHA TOURISM LLC",
        "invoice_number": "222138",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0833_0002.pdf",
        "zoho_journal_id": "3095712000009348003",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-02T12:03:37+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9355001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-01",
        "amount": 0.5,
        "category_id": "3095712000000075884",
        "category_name": "Food Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Nizwa meeting with Municipality eng for Jabal al Shams Project - Food Expense",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "027897",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0833_0003.pdf",
        "zoho_journal_id": "3095712000009355001",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-02T12:02:36+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9349003",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-11-01",
        "amount": 10.0,
        "category_id": "3095712000000075794",
        "category_name": "Fertilizers & Pesticides - Maintanance",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Mr Ali Al Lawati villa- Grower compost 5 bags",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "1280",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0833_0001.pdf",
        "zoho_journal_id": "3095712000009349003",
        "zoho_journal_number": "N/A",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-11-08T16:00:00.000Z",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-11-02T12:01:31+0400",
        "updated_at": "2026-11-08T16:00:00.000Z"
    },
    {
        "id": "exp-9256001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-10-26",
        "amount": 0.7,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Al Fayha Hotel - site visit inspection of Filter & pump panel",
        "project_id": "3095712000002468180",
        "project_name": "44 - Landscaping Maintenance at Al Fayha Hotel",
        "customer_id": "3095712000000091001",
        "customer_name": "AL FEYHA TOURISM LLC",
        "invoice_number": "046838",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0834_0002.pdf",
        "zoho_journal_id": "3095712000009256001",
        "zoho_journal_number": "9654",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:06:07.592+00:00",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Nihal",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-10-26T15:53:15.982391+00:00",
        "updated_at": "2026-10-26T16:06:17.561Z"
    },
    {
        "id": "exp-9178587",
        "employee_id": "emp-40f042c0",
        "employee_name": "Azan",
        "expense_date": "2026-10-22",
        "amount": 15.5,
        "category_id": "3095712000000000460",
        "category_name": "Fuel Expenses",
        "paid_through_account_id": "3095712000008117458",
        "paid_through_account_name": "Azzan Petty Cash",
        "description": "Fuel Expenses",
        "project_id": "3095712000007085859",
        "project_name": "71 - ROYAL OFFICE MAIANTANANCE",
        "customer_id": "3095712000007085845",
        "customer_name": "THE ROYAL OFFICE",
        "invoice_number": "28589291640576",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "9090-10222026091007.pdf",
        "zoho_journal_id": "3095712000009178587",
        "zoho_journal_number": "9633",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:05:36.793+00:00",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Azan",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-10-26T15:53:14.774431+00:00",
        "updated_at": "2026-10-26T16:06:17.444Z"
    },
    {
        "id": "exp-9178506",
        "employee_id": "emp-40f042c0",
        "employee_name": "Azan",
        "expense_date": "2026-10-22",
        "amount": 100.8,
        "category_id": "3095712000000000460",
        "category_name": "Purchase of Materials - Projects",
        "paid_through_account_id": "3095712000008117458",
        "paid_through_account_name": "Azzan Petty Cash",
        "description": "Purchase of Materials - Projects",
        "project_id": "3095712000007085859",
        "project_name": "71 - ROYAL OFFICE MAIANTANANCE",
        "customer_id": "3095712000007085845",
        "customer_name": "THE ROYAL OFFICE",
        "invoice_number": "C26/6579",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0758_0001.pdf",
        "zoho_journal_id": "3095712000009178506",
        "zoho_journal_number": "9632",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:05:36.557+00:00",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Azan",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-10-26T15:53:14.654415+00:00",
        "updated_at": "2026-10-26T16:06:17.252Z"
    },
    {
        "id": "exp-9178486",
        "employee_id": "emp-40f042c0",
        "employee_name": "Azan",
        "expense_date": "2026-10-22",
        "amount": 2.7,
        "category_id": "3095712000000000460",
        "category_name": "Purchase of Materials - Projects",
        "paid_through_account_id": "3095712000008117458",
        "paid_through_account_name": "Azzan Petty Cash",
        "description": "Purchase of Materials - Projects",
        "project_id": "3095712000007085859",
        "project_name": "71 - ROYAL OFFICE MAIANTANANCE",
        "customer_id": "3095712000007085845",
        "customer_name": "THE ROYAL OFFICE",
        "invoice_number": "663445008026582420261020215445",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0758_0002.pdf",
        "zoho_journal_id": "3095712000009178486",
        "zoho_journal_number": "9631",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:05:36.362+00:00",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Azan",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-10-26T15:53:14.465874+00:00",
        "updated_at": "2026-10-26T16:06:17.066Z"
    },
    {
        "id": "exp-9178449",
        "employee_id": "emp-40f042c0",
        "employee_name": "Azan",
        "expense_date": "2026-10-22",
        "amount": 34,
        "category_id": "3095712000000000460",
        "category_name": "Plants & Seasonal Flowers - Projects",
        "paid_through_account_id": "3095712000008117458",
        "paid_through_account_name": "Azzan Petty Cash",
        "description": "Plants & Seasonal Flowers - Projects",
        "project_id": "3095712000007085859",
        "project_name": "71 - ROYAL OFFICE MAIANTANANCE",
        "customer_id": "3095712000007085845",
        "customer_name": "THE ROYAL OFFICE",
        "invoice_number": "1277",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0758_0003.pdf",
        "zoho_journal_id": "3095712000009178449",
        "zoho_journal_number": "9630",
        "sync_status": "synced",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:05:36.138+00:00",
        "added_to_report": false,
        "added_to_report_at": null,
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "created_by": "Azan",
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null,
        "created_at": "2026-10-26T15:53:14.257009+00:00",
        "updated_at": "2026-10-26T16:06:16.949Z"
    },
    {
        "id": "exp-9209001",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-10-20",
        "amount": 4,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Embassy of France - Pressure Testing Work",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "3907",
        "zoho_journal_id": "3095712000009209001",
        "zoho_journal_number": "9641",
        "sync_status": "synced",
        "added_to_report": false,
        "added_to_report_at": null,
        "created_by": "Nihal",
        "created_at": "2026-10-22T16:08:17.653155+00:00",
        "updated_at": "2026-10-26T16:06:17.687Z",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "scan0834_0001.pdf",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:06:07.829+00:00",
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null
    },
    {
        "id": "exp-8ded85b8",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-10-19",
        "amount": 46.2,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Embassy of France - Pressure Testing Work",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "IECITD-26-00701",
        "zoho_journal_id": "3095712000009192009",
        "zoho_journal_number": "9642",
        "sync_status": "synced",
        "added_to_report": false,
        "added_to_report_at": null,
        "created_by": "Nihal",
        "created_at": "2026-10-22T16:08:17.653155+00:00",
        "updated_at": "2026-10-26T16:06:17.876Z",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "20261105121926.pdf",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:06:09.921+00:00",
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null
    },
    {
        "id": "exp-08dbe28b",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-10-18",
        "amount": 10.605,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Embassy of France - Pressure Testing Work",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "221780",
        "zoho_journal_id": "3095712000009210001",
        "zoho_journal_number": "9643",
        "sync_status": "synced",
        "added_to_report": false,
        "added_to_report_at": null,
        "created_by": "Nihal",
        "created_at": "2026-10-22T16:08:17.653155+00:00",
        "updated_at": "2026-10-26T16:06:17.993Z",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "20261105122629.pdf",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:06:10.206+00:00",
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null
    },
    {
        "id": "exp-dd1e2e70",
        "employee_id": "emp-bbcdae95",
        "employee_name": "Nihal",
        "expense_date": "2026-10-18",
        "amount": 1.407,
        "category_id": "3095712000000000460",
        "category_name": "Other Expenses",
        "paid_through_account_id": "3095712000001367590",
        "paid_through_account_name": "Nihal Petty Cash",
        "description": "Embassy of France - Pressure Testing Work",
        "project_id": "3095712000009195012",
        "project_name": "GENERIC PROJECT",
        "customer_id": "3095712000002696521",
        "customer_name": "cash",
        "invoice_number": "AZ/0681/2026",
        "zoho_journal_id": "3095712000009211001",
        "zoho_journal_number": "9644",
        "sync_status": "synced",
        "added_to_report": false,
        "added_to_report_at": null,
        "created_by": "Nihal",
        "created_at": "2026-10-22T16:08:17.653155+00:00",
        "updated_at": "2026-10-26T16:06:18.208Z",
        "cost_center": null,
        "receipt_url": null,
        "receipt_file_name": "20261105122909.pdf",
        "sync_error": null,
        "last_synced_at": "2026-10-26T16:06:10.444+00:00",
        "is_exported": false,
        "exported_at": null,
        "recall_status": null,
        "recall_reason": null,
        "recall_requested_at": null,
        "recall_requested_by": null,
        "recall_reviewed_by": null,
        "recall_reviewed_at": null
    }
],
  sync_logs: [
    {
      id: 'log-1',
      sync_type: 'coa_sync',
      status: 'success',
      details: { accounts_synced: 10 },
      error_message: null,
      created_at: new Date(Date.now() - 600000).toISOString()
    },
    {
      id: 'log-2',
      sync_type: 'projects_sync',
      status: 'success',
      details: { projects_synced: 4 },
      error_message: null,
      created_at: new Date(Date.now() - 500000).toISOString()
    }
  ]
};

// Initialize file if not existing
function loadLocalData() {
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ DB_FILE)) {
      if (defaultBundledJson) {
        try {
          const cloned = JSON.parse(JSON.stringify(defaultBundledJson));
          fs.writeFileSync(DB_FILE, JSON.stringify(cloned, null, 2), 'utf-8');
          return normalizeStoreMultiCompany(cloned);
        } catch {}
      }
      if (fs.existsSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE)) {
        try {
          const bundledRaw = fs.readFileSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE, 'utf-8');
          fs.writeFileSync(DB_FILE, bundledRaw, 'utf-8');
          return normalizeStoreMultiCompany(JSON.parse(bundledRaw));
        } catch (copyErr) {
          console.warn('Could not copy bundled DB_FILE:', copyErr.message);
        }
      }
      try {
        fs.writeFileSync(DB_FILE, JSON.stringify(initialSeedData, null, 2), 'utf-8');
      } catch (wErr) {
        console.warn('Could not initialize local DB_FILE:', wErr.message);
      }
      return normalizeStoreMultiCompany(JSON.parse(JSON.stringify(initialSeedData)));
    }
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed.deleted_expense_ids)) {
      parsed.deleted_expense_ids = [];
    }
    const deletedSet = new Set(parsed.deleted_expense_ids.map(String));

    if (deletedSet.size > 0 && Array.isArray(parsed.expenses)) {
      const beforeCount = parsed.expenses.length;
      parsed.expenses = parsed.expenses.filter(
        e => !deletedSet.has(String(e.id)) && (!e.zoho_journal_id || !deletedSet.has(String(e.zoho_journal_id)))
      );
      if (parsed.expenses.length !== beforeCount) {
        saveLocalData(parsed);
      }
    }

    // Deduplicate expenses sharing the same zoho_journal_id so duplicate records never exist
    if (Array.isArray(parsed.expenses)) {
      const seenZoho = new Map();
      const deduped = [];
      let hadDuplicates = false;
      for (const exp of parsed.expenses) {
        if (exp.zoho_journal_id) {
          const zid = String(exp.zoho_journal_id);
          if (seenZoho.has(zid)) {
            hadDuplicates = true;
            const existing = seenZoho.get(zid);
            // Merge flags if duplicate was marked or exported
            if (exp.added_to_report) {
              existing.added_to_report = true;
              existing.added_to_report_at = exp.added_to_report_at || existing.added_to_report_at || new Date().toISOString();
            }
            if (exp.is_exported) {
              existing.is_exported = true;
              existing.exported_at = exp.exported_at || existing.exported_at || new Date().toISOString();
            }
            continue;
          }
          seenZoho.set(zid, exp);
        }
        deduped.push(exp);
      }
      if (hadDuplicates) {
        parsed.expenses = deduped;
        saveLocalData(parsed);
      }
    }

    // Merge bundled real tokens and projects if parsed lacks them
    const bundled = defaultBundledJson || (fs.existsSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE)
      ? (() => { try { return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE, 'utf-8')); } catch { return null; } })()
      : null);

    if (bundled) {
      try {
        let needsSave = false;
        if (!parsed.zoho_config?.refresh_token && bundled.zoho_config?.refresh_token) {
          parsed.zoho_config.refresh_token = bundled.zoho_config.refresh_token;
          parsed.zoho_config.access_token = bundled.zoho_config.access_token;
          parsed.zoho_config.is_connected = true;
          needsSave = true;
        }
        if ((!parsed.zoho_projects || parsed.zoho_projects.length < 5) && bundled.zoho_projects?.length) {
          parsed.zoho_projects = bundled.zoho_projects;
          needsSave = true;
        }
        if ((!parsed.zoho_accounts || parsed.zoho_accounts.length < 5) && bundled.zoho_accounts?.length) {
          parsed.zoho_accounts = bundled.zoho_accounts;
          needsSave = true;
        }
        if (bundled.expenses?.length && (!parsed.expenses || parsed.expenses.length === 0)) {
          parsed.expenses = bundled.expenses;
          needsSave = true;
        }
        if (bundled.employees?.length) {
          bundled.employees.forEach(be => {
            if (!parsed.employees.some(pe => pe.id === be.id)) {
              parsed.employees.push(be);
              needsSave = true;
            }
          });
        }
        if (needsSave) {
          saveLocalData(parsed);
        }
      } catch (mErr) {}
    }

    return normalizeStoreMultiCompany(parsed);
  } catch (err) {
    console.error('Error loading local data store:', err.message);
    return normalizeStoreMultiCompany(JSON.parse(JSON.stringify(initialSeedData)));
  }
}

function saveLocalData(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    // Mirror to BUNDLED_DB_FILE when distinct and accessible (e.g. In local development or node runtime)
    if (BUNDLED_DB_FILE && BUNDLED_DB_FILE !== DB_FILE && fs.existsSync(path.dirname(BUNDLED_DB_FILE))) {
      try {
        fs.writeFileSync(BUNDLED_DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
      } catch {}
    }
  } catch (err) {
    console.error('Error saving local data store:', err.message);
  }
}

const DEFAULT_COMPANY_ID = 'comp-bright-flowers';
const SUPER_ADMIN_EMAIL = 'kumaresan@company.com';

function isSuperAdminUser(emp) {
  if (!emp) return false;
  return Boolean(emp.is_super_admin) || (emp.email && emp.email.toLowerCase().trim() === SUPER_ADMIN_EMAIL);
}

function buildDefaultCompanyFromZohoConfig(zc = {}) {
  return {
    id: DEFAULT_COMPANY_ID,
    name: zc.organization_name || 'Bright Flowers Trading LLC',
    code: 'BFT',
    logo_url: '/logo-192.png',
    currency_code: 'OMR',
    currency_decimals: 3,
    zoho_client_id: process.env.ZOHO_CLIENT_ID || zc.client_id || '',
    zoho_client_secret: process.env.ZOHO_CLIENT_SECRET || zc.client_secret || '',
    zoho_redirect_uri: process.env.ZOHO_REDIRECT_URI || zc.redirect_uri || 'https://pettycash-pearl.vercel.app/api/zoho/callback',
    zoho_access_token: zc.access_token || '',
    zoho_refresh_token: process.env.ZOHO_REFRESH_TOKEN || zc.refresh_token || '',
    zoho_token_expires_at: zc.token_expires_at || null,
    zoho_organization_id: process.env.ZOHO_ORG_ID || zc.organization_id || '',
    zoho_organization_name: zc.organization_name || 'Bright Flowers Trading LLC',
    zoho_dc_region: process.env.ZOHO_DC || zc.dc_region || 'com',
    zoho_default_expense_account_id: '3095712000000000460',
    zoho_default_expense_account_name: 'Other Expenses',
    zoho_is_connected: Boolean(zc.is_connected),
    zoho_mock_mode: Boolean(zc.mock_mode),
    zoho_last_sync_at: zc.last_sync_at || null,
    is_active: true,
    created_at: zc.created_at || new Date().toISOString(),
    updated_at: zc.updated_at || new Date().toISOString()
  };
}

function companyToZohoConfig(comp) {
  if (!comp) return null;
  const isDefault = comp.id === DEFAULT_COMPANY_ID;
  return {
    id: comp.id,
    company_id: comp.id,
    client_id: (isDefault && !comp.zoho_client_id ? process.env.ZOHO_CLIENT_ID : comp.zoho_client_id) || '',
    client_secret: (isDefault && !comp.zoho_client_secret ? process.env.ZOHO_CLIENT_SECRET : comp.zoho_client_secret) || '',
    redirect_uri: comp.zoho_redirect_uri || (isDefault ? process.env.ZOHO_REDIRECT_URI : '') || 'https://pettycash-pearl.vercel.app/api/zoho/callback',
    access_token: comp.zoho_access_token || '',
    refresh_token: (isDefault && !comp.zoho_refresh_token ? process.env.ZOHO_REFRESH_TOKEN : comp.zoho_refresh_token) || '',
    token_expires_at: comp.zoho_token_expires_at || null,
    organization_id: (isDefault && !comp.zoho_organization_id ? process.env.ZOHO_ORG_ID : comp.zoho_organization_id) || '',
    organization_name: comp.zoho_organization_name || comp.name || '',
    dc_region: comp.zoho_dc_region || (isDefault ? process.env.ZOHO_DC : '') || 'com',
    default_expense_account_id: comp.zoho_default_expense_account_id || (isDefault ? '3095712000000000460' : ''),
    default_expense_account_name: comp.zoho_default_expense_account_name || 'Other Expenses',
    is_connected: Boolean(comp.zoho_is_connected),
    mock_mode: Boolean(comp.zoho_mock_mode),
    last_sync_at: comp.zoho_last_sync_at || null
  };
}

function normalizeStoreMultiCompany(parsed) {
  if (!parsed) return parsed;
  let changed = false;

  if (!Array.isArray(parsed.companies) || parsed.companies.length === 0) {
    parsed.companies = [buildDefaultCompanyFromZohoConfig(parsed.zoho_config || {})];
    changed = true;
  }

  if (Array.isArray(parsed.employees)) {
    parsed.employees.forEach(emp => {
      if (!emp.company_id) {
        emp.company_id = DEFAULT_COMPANY_ID;
        changed = true;
      }
      if (isSuperAdminUser(emp) && !emp.is_super_admin) {
        emp.is_super_admin = true;
        changed = true;
      }
    });
  }

  if (Array.isArray(parsed.expenses)) {
    parsed.expenses.forEach(exp => {
      if (!exp.company_id) {
        exp.company_id = DEFAULT_COMPANY_ID;
        changed = true;
      }
    });
  }

  ['zoho_accounts', 'zoho_projects', 'zoho_contacts', 'sync_logs'].forEach(key => {
    if (Array.isArray(parsed[key])) {
      parsed[key].forEach(item => {
        if (!item.company_id) {
          item.company_id = DEFAULT_COMPANY_ID;
          changed = true;
        }
      });
    }
  });

  if (changed) {
    saveLocalData(parsed);
  }
  return parsed;
}

// Track any columns missing from an older live Supabase schema so writes never silently fail
const missingSupabaseColumns = {
  companies: new Set(),
  expenses: new Set(),
  employees: new Set(),
  zoho_config: new Set(),
  zoho_accounts_cache: new Set(),
  zoho_projects_cache: new Set(),
  zoho_contacts_cache: new Set(),
  sync_logs: new Set()
};

function extractMissingColumnName(errorMsg = '') {
  if (!errorMsg) return null;
  // PostgREST PGRST204: "Could not find the 'report_id' column of 'expenses' in the schema cache"
  let m = errorMsg.match(/Could not find the '([^']+)' column/i);
  if (m) return m[1];
  // Postgres 42703: 'column "report_id" of relation "expenses" does not exist'
  m = errorMsg.match(/column "([^"]+)" of relation/i);
  if (m) return m[1];
  // Generic: 'column expenses.report_id does not exist'
  m = errorMsg.match(/column [a-z0-9_]+\.([a-z0-9_]+) does not exist/i);
  if (m) return m[1];
  return null;
}

// Resilient Supabase write helper: automatically strips columns absent from an older live DB schema and retries
async function resilientSupabaseWrite(table, operation, payload, matchCol = null, matchVal = null) {
  const missingSet = missingSupabaseColumns[table] || new Set();
  const cleanPayload = { ...payload };
  missingSet.forEach(col => delete cleanPayload[col]);

  for (let attempt = 0; attempt < 20; attempt++) {
    let res;
    if (operation === 'update' && matchCol) {
      res = await supabase.from(table).update(cleanPayload).eq(matchCol, matchVal).select().maybeSingle();
    } else {
      res = await supabase.from(table).upsert(cleanPayload).select().maybeSingle();
    }

    if (!res.error) {
      return { data: res.data, error: null };
    }

    const missingCol = extractMissingColumnName(res.error.message || '');
    if (missingCol && Object.prototype.hasOwnProperty.call(cleanPayload, missingCol)) {
      console.warn(`⚠️ Supabase [${table}] missing column '${missingCol}' — auto-stripping and retrying write.`);
      missingSet.add(missingCol);
      delete cleanPayload[missingCol];
      continue;
    }

    return { data: null, error: res.error };
  }

  return { data: null, error: new Error(`Supabase write to ${table} exceeded schema retry limit`) };
}

// Helper: compute transparent balance fields for an employee
// zoho_balance: official closing balance from Zoho Books (includes only synced expenses)
// pending_export_total: sum of local draft/unsynced expenses NOT YET in Zoho Books
// available_balance / current_balance: zoho_balance - pending_export_total
function computeEmployeeBalanceView(emp, allExpenses = []) {
  if (!emp) return emp;
  const empNameLower = (emp.name || '').toLowerCase().trim();
  const empExpenses = (allExpenses || []).filter(e =>
    e.employee_id === emp.id ||
    (empNameLower && e.employee_name && e.employee_name.toLowerCase().trim() === empNameLower)
  );

  // Expenses that have NEVER been pushed to Zoho Books yet
  const unsyncedLocal = empExpenses.filter(e => !e.zoho_journal_id && e.sync_status !== 'synced');
  const pendingExportTotal = unsyncedLocal.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);

  // Count of all unexported expenses (draft + staged + failed)
  const unexported = empExpenses.filter(e => !e.is_exported);
  const unexportedTotal = unexported.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0);
  const stagedCount = unexported.filter(e => Boolean(e.added_to_report)).length;
  const draftCount = unexported.length - stagedCount;

  const baseZohoBalance = emp.zoho_balance !== undefined && emp.zoho_balance !== null
    ? parseFloat(emp.zoho_balance)
    : parseFloat(emp.current_balance !== undefined && emp.current_balance !== null ? emp.current_balance : (emp.initial_float || 0));

  const availableBalance = Number((baseZohoBalance - pendingExportTotal).toFixed(3));

  return {
    ...emp,
    zoho_balance: Number(baseZohoBalance.toFixed(3)),
    pending_export_total: Number(pendingExportTotal.toFixed(3)),
    pending_export_count: unsyncedLocal.length,
    unexported_total: Number(unexportedTotal.toFixed(3)),
    unexported_count: unexported.length,
    draft_count: draftCount,
    staged_count: stagedCount,
    available_balance: availableBalance,
    current_balance: availableBalance
  };
}

// Unified Database Access Layer
const db = {
  get isLive() {
    return isLiveSupabase;
  },
  get isConfigured() {
    return Boolean(supabase);
  },
  get lastError() {
    return lastSupabaseError;
  },
  async ensureLive() {
    return await ensureLiveSupabase();
  },
  supabase,

  // ---------------------------------------------------------------------------
  // COMPANIES (Multi-Tenant Management)
  // ---------------------------------------------------------------------------
  async getCompanies(includeInactive = false) {
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        let q = supabase.from('companies').select('*').order('created_at', { ascending: true });
        if (!includeInactive) q = q.eq('is_active', true);
        const { data, error } = await q;
        if (!error && Array.isArray(data) && data.length > 0) return data;
      } catch (err) {
        console.warn('Supabase getCompanies fallback notice:', err.message);
      }
    }
    const store = loadLocalData();
    const list = store.companies || [buildDefaultCompanyFromZohoConfig(store.zoho_config || {})];
    return includeInactive ? list : list.filter(c => c.is_active !== false);
  },

  async getCompanyById(companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase.from('companies').select('*').eq('id', targetId).maybeSingle();
        if (!error && data) return data;
      } catch {}
    }
    const store = loadLocalData();
    const list = store.companies || [buildDefaultCompanyFromZohoConfig(store.zoho_config || {})];
    return list.find(c => c.id === targetId) || (targetId === DEFAULT_COMPANY_ID ? list[0] : null);
  },

  async saveCompany(company) {
    const nowIso = new Date().toISOString();
    const persistComp = {
      ...company,
      updated_at: nowIso
    };
    if (!persistComp.created_at) persistComp.created_at = nowIso;

    const live = await ensureLiveSupabase();
    if (live) {
      const allowedCompCols = [
        'id', 'name', 'code', 'logo_url', 'currency_code', 'currency_decimals',
        'zoho_client_id', 'zoho_client_secret', 'zoho_redirect_uri',
        'zoho_access_token', 'zoho_refresh_token', 'zoho_token_expires_at',
        'zoho_organization_id', 'zoho_organization_name', 'zoho_dc_region',
        'zoho_default_expense_account_id', 'zoho_default_expense_account_name',
        'zoho_is_connected', 'zoho_mock_mode', 'zoho_last_sync_at',
        'is_active', 'created_at', 'updated_at'
      ];
      const dbComp = {};
      allowedCompCols.forEach(col => {
        if (persistComp[col] !== undefined) dbComp[col] = persistComp[col];
      });
      const { error } = await resilientSupabaseWrite('companies', 'upsert', dbComp);
      if (error) {
        console.warn('Supabase company upsert notice:', error.message);
      }
    }

    const store = loadLocalData();
    if (!Array.isArray(store.companies)) store.companies = [];
    const idx = store.companies.findIndex(c => c.id === persistComp.id);
    if (idx >= 0) {
      store.companies[idx] = { ...store.companies[idx], ...persistComp };
    } else {
      store.companies.push(persistComp);
    }
    saveLocalData(store);
    return await this.getCompanyById(persistComp.id);
  },

  async deleteCompany(companyId) {
    if (!companyId || companyId === DEFAULT_COMPANY_ID) {
      throw new Error('Cannot permanently delete the primary default company.');
    }
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        await supabase.from('companies').delete().eq('id', companyId);
      } catch {}
    }
    const store = loadLocalData();
    store.companies = (store.companies || []).filter(c => c.id !== companyId);
    saveLocalData(store);
    return true;
  },

  // ---------------------------------------------------------------------------
  // PER-COMPANY ZOHO BOOKS CONFIG
  // ---------------------------------------------------------------------------
  async getZohoConfig(companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const comp = await this.getCompanyById(targetId);
    if (comp) {
      return companyToZohoConfig(comp);
    }
    // Legacy fallback only for default company
    if (targetId === DEFAULT_COMPANY_ID) {
      let cfg = null;
      const live = await ensureLiveSupabase();
      if (live) {
        const { data, error } = await supabase.from('zoho_config').select('*').eq('id', 1).maybeSingle();
        if (!error && data) cfg = data;
      }
      if (!cfg) {
        const store = loadLocalData();
        cfg = store.zoho_config || {};
      }
      return companyToZohoConfig(buildDefaultCompanyFromZohoConfig(cfg));
    }
    return null;
  },

  async updateZohoConfig(updates, companyId = DEFAULT_COMPANY_ID) {
    // Support both (updates, companyId) and legacy (updates) signatures
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const existing = await this.getCompanyById(targetId);
    if (!existing) {
      throw new Error(`Company ${targetId} not found`);
    }

    const mapped = {};
    if (updates.client_id !== undefined) mapped.zoho_client_id = updates.client_id;
    if (updates.client_secret !== undefined) mapped.zoho_client_secret = updates.client_secret;
    if (updates.redirect_uri !== undefined) mapped.zoho_redirect_uri = updates.redirect_uri;
    if (updates.access_token !== undefined) mapped.zoho_access_token = updates.access_token;
    if (updates.refresh_token !== undefined) mapped.zoho_refresh_token = updates.refresh_token;
    if (updates.token_expires_at !== undefined) mapped.zoho_token_expires_at = updates.token_expires_at;
    if (updates.organization_id !== undefined) mapped.zoho_organization_id = updates.organization_id;
    if (updates.organization_name !== undefined) mapped.zoho_organization_name = updates.organization_name;
    if (updates.dc_region !== undefined) mapped.zoho_dc_region = updates.dc_region;
    if (updates.default_expense_account_id !== undefined) mapped.zoho_default_expense_account_id = updates.default_expense_account_id;
    if (updates.default_expense_account_name !== undefined) mapped.zoho_default_expense_account_name = updates.default_expense_account_name;
    if (updates.is_connected !== undefined) mapped.zoho_is_connected = Boolean(updates.is_connected);
    if (updates.mock_mode !== undefined) mapped.zoho_mock_mode = Boolean(updates.mock_mode);
    if (updates.last_sync_at !== undefined) mapped.zoho_last_sync_at = updates.last_sync_at;

    const savedComp = await this.saveCompany({ ...existing, ...mapped });

    // Mirror default company updates to legacy zoho_config for backward compatibility
    if (targetId === DEFAULT_COMPANY_ID) {
      const live = await ensureLiveSupabase();
      if (live) {
        try {
          await resilientSupabaseWrite('zoho_config', 'update', { ...updates, updated_at: new Date().toISOString() }, 'id', 1);
        } catch {}
      }
      const store = loadLocalData();
      store.zoho_config = { ...(store.zoho_config || {}), ...updates, updated_at: new Date().toISOString() };
      saveLocalData(store);
    }

    return companyToZohoConfig(savedComp);
  },

  // ---------------------------------------------------------------------------
  // EMPLOYEES (Strictly 1 company per user, except Super Admin kumaresan@company.com)
  // ---------------------------------------------------------------------------
  async getRawEmployees(companyId = null) {
    const live = await ensureLiveSupabase();
    if (live) {
      let query = supabase.from('employees').select('*').order('name');
      if (companyId) query = query.eq('company_id', companyId);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return data.map(e => ({
          ...e,
          company_id: e.company_id || DEFAULT_COMPANY_ID,
          is_super_admin: isSuperAdminUser(e)
        }));
      }
    }
    const store = loadLocalData();
    let list = (store.employees || []).map(e => ({
      ...e,
      company_id: e.company_id || DEFAULT_COMPANY_ID,
      is_super_admin: isSuperAdminUser(e)
    }));
    if (companyId) {
      list = list.filter(e => e.company_id === companyId);
    }
    return list;
  },

  async getEmployees(companyId = null) {
    const [employees, expenses] = await Promise.all([
      this.getRawEmployees(companyId),
      this.getExpenses(companyId ? { company_id: companyId } : {})
    ]);
    return employees.map(emp => computeEmployeeBalanceView(emp, expenses));
  },

  async getEmployeeById(id) {
    let emp = null;
    const live = await ensureLiveSupabase();
    if (live) {
      const { data, error } = await supabase.from('employees').select('*').eq('id', id).maybeSingle();
      if (!error && data) emp = data;
    }
    if (!emp) {
      const store = loadLocalData();
      emp = (store.employees || []).find(e => e.id === id);
    }
    if (!emp) return null;
    emp = {
      ...emp,
      company_id: emp.company_id || DEFAULT_COMPANY_ID,
      is_super_admin: isSuperAdminUser(emp)
    };
    const expenses = await this.getExpenses({ company_id: emp.company_id, employee_id: emp.id });
    return computeEmployeeBalanceView(emp, expenses);
  },

  async getEmployeeByLogin(identifier) {
    const cleanId = String(identifier || '').trim().toLowerCase();
    if (!cleanId) return null;
    const all = await this.getRawEmployees(null);
    return all.find(
      e =>
        (e.email && e.email.toLowerCase() === cleanId) ||
        (e.employee_code && e.employee_code.toLowerCase() === cleanId)
    ) || null;
  },

  async saveEmployee(employee) {
    const {
      pending_export_total,
      pending_export_count,
      unexported_total,
      unexported_count,
      draft_count,
      staged_count,
      available_balance,
      ...persistEmp
    } = employee;

    persistEmp.company_id = persistEmp.company_id || DEFAULT_COMPANY_ID;
    persistEmp.is_super_admin = isSuperAdminUser(persistEmp);

    const live = await ensureLiveSupabase();
    if (live) {
      const allowedEmpCols = [
        'id', 'company_id', 'auth_user_id', 'name', 'email', 'employee_code', 'password', 'role',
        'is_super_admin', 'petty_cash_account_id', 'petty_cash_account_name', 'initial_float',
        'zoho_balance', 'current_balance', 'default_project_id', 'default_project_name',
        'department', 'is_active', 'created_at', 'updated_at'
      ];
      const dbEmp = {};
      allowedEmpCols.forEach(col => {
        if (persistEmp[col] !== undefined) dbEmp[col] = persistEmp[col];
      });
      dbEmp.updated_at = new Date().toISOString();
      const { error } = await resilientSupabaseWrite('employees', 'upsert', dbEmp);
      if (error) console.warn('Supabase employee upsert notice:', error.message);
    }

    const store = loadLocalData();
    const idx = store.employees.findIndex(e => e.id === persistEmp.id);
    if (idx >= 0) {
      const existing = store.employees[idx];
      const nextZohoBal = persistEmp.zoho_balance !== undefined
        ? parseFloat(persistEmp.zoho_balance)
        : (existing.zoho_balance !== undefined ? parseFloat(existing.zoho_balance) : parseFloat(existing.current_balance || existing.initial_float || 0));
      store.employees[idx] = {
        ...existing,
        ...persistEmp,
        zoho_balance: nextZohoBal,
        updated_at: new Date().toISOString()
      };
    } else {
      const startFloat = persistEmp.initial_float !== undefined ? parseFloat(persistEmp.initial_float) : 0;
      const startZohoBal = persistEmp.zoho_balance !== undefined ? parseFloat(persistEmp.zoho_balance) : startFloat;
      store.employees.push({
        ...persistEmp,
        initial_float: startFloat,
        zoho_balance: startZohoBal,
        current_balance: startZohoBal,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
    saveLocalData(store);
    return await this.getEmployeeById(persistEmp.id);
  },

  async deleteEmployee(id) {
    const live = await ensureLiveSupabase();
    if (live) {
      await supabase.from('employees').delete().eq('id', id);
    }
    const store = loadLocalData();
    store.employees = store.employees.filter(e => e.id !== id);
    saveLocalData(store);
    return true;
  },

  async recalculateBalance(employeeId) {
    if (!employeeId) return;
    const nowIso = new Date().toISOString();
    const live = await ensureLiveSupabase();

    if (live) {
      try {
        const { data: liveEmp, error: empErr } = await supabase
          .from('employees')
          .select('*')
          .eq('id', employeeId)
          .maybeSingle();

        if (!empErr && liveEmp) {
          const cid = liveEmp.company_id || DEFAULT_COMPANY_ID;
          const liveExpenses = await this.getExpenses({ company_id: cid, employee_id: employeeId });
          const computed = computeEmployeeBalanceView(liveEmp, liveExpenses);
          // Preserve official zoho_balance; only update current_balance (available balance after local drafts)
          const updatePayload = {
            current_balance: computed.available_balance,
            updated_at: nowIso
          };
          if (liveEmp.zoho_balance === null || liveEmp.zoho_balance === undefined) {
            updatePayload.zoho_balance = computed.zoho_balance;
          }
          await resilientSupabaseWrite('employees', 'update', updatePayload, 'id', employeeId);
        }
      } catch (err) {
        console.warn('Supabase recalculateBalance notice:', err.message);
      }
    }

    const store = loadLocalData();
    const emp = (store.employees || []).find(e => e.id === employeeId);
    if (emp) {
      const computed = computeEmployeeBalanceView(emp, store.expenses || []);
      emp.zoho_balance = computed.zoho_balance;
      emp.current_balance = computed.available_balance;
      emp.updated_at = nowIso;
      saveLocalData(store);
    }
  },

  // Update the official Zoho Books closing balance for an employee in BOTH Supabase & local fallback
  // Recomputes available_balance = liveZohoBalance - pending_export_total using LIVE Supabase expenses
  async updateEmployeeZohoBalance(employeeId, liveZohoBalance) {
    const parsedZohoBal = parseFloat(liveZohoBalance);
    if (!employeeId || isNaN(parsedZohoBal)) return;
    const nowIso = new Date().toISOString();

    let availableBal = parsedZohoBal;
    const live = await ensureLiveSupabase();

    if (live) {
      try {
        const { data: liveEmp, error: empErr } = await supabase
          .from('employees')
          .select('*')
          .eq('id', employeeId)
          .maybeSingle();

        if (!empErr && liveEmp) {
          const cid = liveEmp.company_id || DEFAULT_COMPANY_ID;
          const liveExpenses = await this.getExpenses({ company_id: cid, employee_id: employeeId });
          const computed = computeEmployeeBalanceView(
            { ...liveEmp, zoho_balance: parsedZohoBal },
            liveExpenses
          );
          availableBal = computed.available_balance;
        }

        await resilientSupabaseWrite(
          'employees',
          'update',
          {
            zoho_balance: Number(parsedZohoBal.toFixed(3)),
            current_balance: Number(availableBal.toFixed(3)),
            updated_at: nowIso
          },
          'id',
          employeeId
        );
      } catch (err) {
        console.warn('Supabase updateEmployeeZohoBalance notice:', err.message);
      }
    }

    const store = loadLocalData();
    const emp = (store.employees || []).find(e => e.id === employeeId);
    if (emp) {
      emp.zoho_balance = Number(parsedZohoBal.toFixed(3));
      if (!live) {
        const computed = computeEmployeeBalanceView(emp, store.expenses || []);
        availableBal = computed.available_balance;
      }
      emp.current_balance = Number(availableBal.toFixed(3));
      emp.updated_at = nowIso;
      saveLocalData(store);
    }
  },

  // Alias kept for backward compatibility
  async updateEmployeeBalance(employeeId, newZohoBalance) {
    return this.updateEmployeeZohoBalance(employeeId, newZohoBalance);
  },

  async getExpenses(filters = {}) {
    let list = [];
    const live = await ensureLiveSupabase();
    if (live) {
      let query = supabase.from('expenses').select('*').order('expense_date', { ascending: false });
      if (filters.company_id) query = query.eq('company_id', filters.company_id);
      if (filters.employee_id) query = query.eq('employee_id', filters.employee_id);
      if (filters.project_id) query = query.eq('project_id', filters.project_id);
      if (filters.start_date) query = query.gte('expense_date', filters.start_date);
      if (filters.end_date) query = query.lte('expense_date', filters.end_date);
      if (filters.added_to_report !== undefined && filters.added_to_report !== '') {
        const boolVal = filters.added_to_report === true || filters.added_to_report === 'true';
        query = query.eq('added_to_report', boolVal);
      }
      if (filters.is_exported !== undefined && filters.is_exported !== '') {
        const boolVal = filters.is_exported === true || filters.is_exported === 'true';
        query = query.eq('is_exported', boolVal);
      }
      const { data, error } = await query;
      if (!error && data) {
        let filtered = data.map(e => ({ ...e, company_id: e.company_id || DEFAULT_COMPANY_ID }));
        if (filters.search) {
          const s = filters.search.toLowerCase();
          filtered = filtered.filter(e =>
            (e.description && e.description.toLowerCase().includes(s)) ||
            (e.category_name && e.category_name.toLowerCase().includes(s)) ||
            (e.employee_name && e.employee_name.toLowerCase().includes(s)) ||
            (e.invoice_number && e.invoice_number.toLowerCase().includes(s)) ||
            (e.project_name && e.project_name.toLowerCase().includes(s)) ||
            (e.report_id && e.report_id.toLowerCase().includes(s))
          );
        }
        return filtered;
      }
    }

    const store = loadLocalData();
    list = [...(store.expenses || [])].map(e => ({ ...e, company_id: e.company_id || DEFAULT_COMPANY_ID }));
    if (filters.company_id) {
      list = list.filter(e => e.company_id === filters.company_id);
    }
    if (filters.employee_id) {
      const targetEmp = (store.employees || []).find(emp => emp.id === filters.employee_id);
      const empName = targetEmp?.name?.toLowerCase().trim();
      list = list.filter(e =>
        e.employee_id === filters.employee_id ||
        (empName && e.employee_name && e.employee_name.toLowerCase().trim() === empName)
      );
    }
    if (filters.project_id) list = list.filter(e => String(e.project_id) === String(filters.project_id));
    if (filters.start_date) list = list.filter(e => e.expense_date >= filters.start_date);
    if (filters.end_date) list = list.filter(e => e.expense_date <= filters.end_date);
    if (filters.added_to_report !== undefined && filters.added_to_report !== '') {
      const boolVal = filters.added_to_report === true || filters.added_to_report === 'true';
      list = list.filter(e => Boolean(e.added_to_report) === boolVal);
    }
    if (filters.is_exported !== undefined && filters.is_exported !== '') {
      const boolVal = filters.is_exported === true || filters.is_exported === 'true';
      list = list.filter(e => Boolean(e.is_exported) === boolVal);
    }
    if (filters.search) {
      const s = filters.search.toLowerCase();
      list = list.filter(e =>
        (e.description && e.description.toLowerCase().includes(s)) ||
        (e.category_name && e.category_name.toLowerCase().includes(s)) ||
        (e.employee_name && e.employee_name.toLowerCase().includes(s)) ||
        (e.invoice_number && e.invoice_number.toLowerCase().includes(s)) ||
        (e.project_name && e.project_name.toLowerCase().includes(s)) ||
        (e.report_id && e.report_id.toLowerCase().includes(s))
      );
    }

    // Deduplicate by id and non-null zoho_journal_id
    const seenIds = new Set();
    const seenZoho = new Set();
    list = list.filter((e) => {
      if (e.id && seenIds.has(String(e.id))) return false;
      if (e.id) seenIds.add(String(e.id));
      if (e.zoho_journal_id) {
        const zid = String(e.zoho_journal_id);
        if (seenZoho.has(zid)) return false;
        seenZoho.add(zid);
      }
      return true;
    });

    list.sort((a, b) => {
      const dateA = a.expense_date || '';
      const dateB = b.expense_date || '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
    return list;
  },

  async getExpensesByIds(ids = [], companyId = null) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const idSet = new Set(ids.map(String));
    const all = await this.getExpenses(companyId ? { company_id: companyId } : {});
    return all.filter(e =>
      idSet.has(String(e.id)) ||
      (e.zoho_journal_id && idSet.has(String(e.zoho_journal_id)))
    );
  },

  async getExpenseById(id, companyId = null) {
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        let q = supabase.from('expenses').select('*').eq('id', id);
        if (companyId) q = q.eq('company_id', companyId);
        const byId = await q.maybeSingle();
        if (!byId.error && byId.data) return { ...byId.data, company_id: byId.data.company_id || DEFAULT_COMPANY_ID };
      } catch {}
      try {
        let q = supabase.from('expenses').select('*').eq('zoho_journal_id', id);
        if (companyId) q = q.eq('company_id', companyId);
        const byZoho = await q.maybeSingle();
        if (!byZoho.error && byZoho.data) return { ...byZoho.data, company_id: byZoho.data.company_id || DEFAULT_COMPANY_ID };
      } catch {}
    }
    const store = loadLocalData();
    return (store.expenses || []).find(e =>
      (!companyId || (e.company_id || DEFAULT_COMPANY_ID) === companyId) &&
      (String(e.id) === String(id) ||
        (e.zoho_journal_id && String(e.zoho_journal_id) === String(id)))
    );
  },

  async saveExpense(expense) {
    const store = loadLocalData();
    const emp = (store.employees || []).find(e => e.id === expense.employee_id);
    if (emp) {
      expense.employee_name = emp.name;
      if (!expense.company_id) expense.company_id = emp.company_id || DEFAULT_COMPANY_ID;
    }
    expense.company_id = expense.company_id || DEFAULT_COMPANY_ID;

    // Match strictly by exact id or exact zoho_journal_id (NEVER match by invoice_number to avoid colliding receipts!)
    const existing = (store.expenses || []).find(e =>
      (expense.id && String(e.id) === String(expense.id)) ||
      (expense.zoho_journal_id && e.zoho_journal_id && String(e.zoho_journal_id) === String(expense.zoho_journal_id))
    );

    if (existing) {
      if (!expense.id) expense.id = existing.id;
      if (expense.added_to_report === undefined) {
        expense.added_to_report = existing.added_to_report ?? false;
        expense.added_to_report_at = existing.added_to_report_at ?? null;
      }
      if (expense.is_exported === undefined) {
        expense.is_exported = existing.is_exported ?? false;
        expense.exported_at = existing.exported_at ?? null;
      }
      if (expense.report_id === undefined) {
        expense.report_id = existing.report_id ?? null;
      }
      if (expense.recall_status === undefined) {
        expense.recall_status = existing.recall_status ?? null;
        expense.recall_reason = existing.recall_reason ?? null;
        expense.recall_requested_at = existing.recall_requested_at ?? null;
        expense.recall_requested_by = existing.recall_requested_by ?? null;
        expense.recall_reviewed_by = existing.recall_reviewed_by ?? null;
        expense.recall_reviewed_at = existing.recall_reviewed_at ?? null;
      }
      if (expense.receipt_url === undefined) expense.receipt_url = existing.receipt_url ?? null;
      if (expense.receipt_file_name === undefined) expense.receipt_file_name = existing.receipt_file_name ?? null;
    } else {
      if (expense.added_to_report === undefined) {
        expense.added_to_report = false;
        expense.added_to_report_at = null;
      }
      if (expense.is_exported === undefined) {
        expense.is_exported = false;
        expense.exported_at = null;
      }
      if (expense.recall_status === undefined) {
        expense.recall_status = null;
      }
      if (!expense.sync_status) {
        expense.sync_status = 'pending';
      }
    }

    // Resolve project_name from cached projects if missing
    if (store.zoho_projects && expense.project_id && !expense.project_name) {
      const p = store.zoho_projects.find(proj => String(proj.project_id) === String(expense.project_id));
      if (p) expense.project_name = p.project_name;
    }

    const nowIso = new Date().toISOString();
    const live = await ensureLiveSupabase();

    if (live) {
      const allowedCols = [
        'id', 'company_id', 'employee_id', 'employee_name', 'expense_date', 'amount',
        'category_id', 'category_name', 'paid_through_account_id', 'paid_through_account_name',
        'description', 'project_id',
        'project_name', 'customer_id', 'customer_name', 'cost_center',
        'invoice_number', 'receipt_url', 'receipt_file_name',
        'zoho_journal_id', 'zoho_journal_number', 'sync_status',
        'sync_error', 'last_synced_at', 'created_by', 'added_to_report',
        'added_to_report_at', 'is_exported', 'exported_at', 'report_id', 'recall_status',
        'recall_reason', 'recall_requested_at', 'recall_requested_by',
        'recall_reviewed_by', 'recall_reviewed_at'
      ];
      const dbExpense = {};
      allowedCols.forEach(col => {
        if (expense[col] !== undefined) dbExpense[col] = expense[col];
      });
      // Keep Supabase check-constraint compatible ('pending', 'synced', 'failed')
      if (dbExpense.sync_status === 'not_synced' || dbExpense.sync_status === 'modified') {
        dbExpense.sync_status = 'pending';
      }
      dbExpense.updated_at = nowIso;

      // Check if row already exists in Supabase (by id or zoho_journal_id) so edits use UPDATE cleanly
      let supaResult;
      let existingRow = null;
      if (dbExpense.id) {
        try {
          const r = await supabase.from('expenses').select('id').eq('id', dbExpense.id).maybeSingle();
          if (!r.error && r.data) existingRow = r.data;
        } catch {}
      }
      if (!existingRow && dbExpense.zoho_journal_id) {
        try {
          const r = await supabase.from('expenses').select('id').eq('zoho_journal_id', dbExpense.zoho_journal_id).maybeSingle();
          if (!r.error && r.data) existingRow = r.data;
        } catch {}
      }

      if (existingRow) {
        const { id: _id, ...updateFields } = dbExpense;
        supaResult = await resilientSupabaseWrite('expenses', 'update', updateFields, 'id', existingRow.id);
      } else {
        supaResult = await resilientSupabaseWrite('expenses', 'upsert', dbExpense);
      }

      const { data, error } = supaResult;
      if (!error && data) {
        if (existing) {
          Object.assign(existing, expense, data, { updated_at: nowIso });
        } else {
          store.expenses.unshift({ ...expense, ...data, created_at: data.created_at || nowIso, updated_at: nowIso });
        }
        saveLocalData(store);
        await this.recalculateBalance(expense.employee_id);
        return { ...expense, ...data };
      } else if (error) {
        console.error('❌ Supabase expense write failed:', error.message);
        throw new Error(`Database save failed: ${error.message}`);
      }
    }

    if (existing) {
      Object.assign(existing, expense, {
        id: existing.id || expense.id,
        updated_at: nowIso
      });
    } else {
      store.expenses.unshift({
        ...expense,
        created_at: expense.created_at || nowIso,
        updated_at: nowIso
      });
    }
    saveLocalData(store);
    await this.recalculateBalance(expense.employee_id);
    return existing || store.expenses[0];
  },

  async saveExpensesBatch(expensesList = []) {
    if (!Array.isArray(expensesList) || expensesList.length === 0) return [];
    const results = [];
    for (const exp of expensesList) {
      const saved = await this.saveExpense(exp);
      results.push(saved);
    }
    return results;
  },

  isDeletedExpense(id, zohoId) {
    const store = loadLocalData();
    const deletedSet = new Set((store.deleted_expense_ids || []).map(String));
    if (id && deletedSet.has(String(id))) return true;
    if (zohoId && deletedSet.has(String(zohoId))) return true;
    return false;
  },

  async deleteExpense(id) {
    const store = loadLocalData();
    const strId = String(id);
    const exp = (store.expenses || []).find(
      e => String(e.id) === strId || (e.zoho_journal_id && String(e.zoho_journal_id) === strId)
    );
    const empId = exp ? exp.employee_id : null;

    if (!Array.isArray(store.deleted_expense_ids)) {
      store.deleted_expense_ids = [];
    }
    if (exp?.zoho_journal_id && !store.deleted_expense_ids.includes(String(exp.zoho_journal_id))) {
      store.deleted_expense_ids.push(String(exp.zoho_journal_id));
    }

    const live = await ensureLiveSupabase();
    if (live) {
      try {
        await supabase.from('expenses').delete().or(`id.eq.${id},zoho_journal_id.eq.${id}`);
      } catch (err) {
        console.warn('Supabase deleteExpense notice:', err.message);
      }
    }

    store.expenses = (store.expenses || []).filter(
      e => String(e.id) !== strId &&
           (!exp?.id || String(e.id) !== String(exp.id)) &&
           (!e.zoho_journal_id || String(e.zoho_journal_id) !== strId) &&
           (!exp?.zoho_journal_id || !e.zoho_journal_id || String(e.zoho_journal_id) !== String(exp.zoho_journal_id))
    );
    saveLocalData(store);

    if (empId) {
      await this.recalculateBalance(empId);
    }
    return true;
  },

  async getZohoAccounts(companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase
          .from('zoho_accounts_cache')
          .select('*')
          .eq('company_id', targetId)
          .order('account_name', { ascending: true });
        if (!error && data && data.length) return data;
      } catch {}
    }
    const store = loadLocalData();
    const accounts = (store.zoho_accounts || [])
      .filter(a => (a.company_id || DEFAULT_COMPANY_ID) === targetId);
    accounts.sort((a, b) => (a.account_name || '').localeCompare(b.account_name || ''));
    return accounts;
  },

  async setZohoAccounts(accounts, companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const stamped = (accounts || []).map(a => ({
      ...a,
      company_id: targetId,
      account_id: String(a.account_id)
    }));

    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const allowed = stamped.map(a => ({
          company_id: targetId,
          account_id: String(a.account_id),
          account_name: a.account_name,
          account_code: a.account_code || '',
          account_type: a.account_type,
          current_balance: a.current_balance ?? 0,
          is_active: a.is_active !== false,
          last_synced: a.last_synced || new Date().toISOString()
        }));
        for (let i = 0; i < allowed.length; i += 100) {
          await supabase.from('zoho_accounts_cache').upsert(allowed.slice(i, i + 100));
        }
      } catch (err) {
        console.warn('Supabase accounts upsert notice:', err.message);
      }
    }
    const store = loadLocalData();
    const others = (store.zoho_accounts || []).filter(a => (a.company_id || DEFAULT_COMPANY_ID) !== targetId);
    store.zoho_accounts = [...others, ...stamped];
    saveLocalData(store);
  },

  async getZohoProjects(companyId = DEFAULT_COMPANY_ID, includeInactive = false) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const isActiveProject = (p) => String(p.status || 'active').toLowerCase() === 'active';
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase
          .from('zoho_projects_cache')
          .select('*')
          .eq('company_id', targetId)
          .order('project_name', { ascending: true });
        if (!error && data && data.length) {
          return includeInactive ? data : data.filter(isActiveProject);
        }
      } catch (err) {
        console.warn('Supabase projects query notice:', err.message);
      }
    }
    const store = loadLocalData();
    const list = (store.zoho_projects || []).filter(p => (p.company_id || DEFAULT_COMPANY_ID) === targetId);
    return includeInactive ? list : list.filter(isActiveProject);
  },

  async setZohoProjects(projects, companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const stamped = (projects || []).map(p => ({
      ...p,
      company_id: targetId,
      project_id: String(p.project_id)
    }));

    const live = await ensureLiveSupabase();
    if (live) {
      try {
        // Replace company's project cache so newly inactivated Zoho projects are removed immediately
        await supabase.from('zoho_projects_cache').delete().eq('company_id', targetId);
        for (let i = 0; i < stamped.length; i += 100) {
          await supabase.from('zoho_projects_cache').upsert(stamped.slice(i, i + 100));
        }
      } catch (err) {
        console.warn('Supabase projects upsert notice:', err.message);
      }
    }
    const store = loadLocalData();
    const others = (store.zoho_projects || []).filter(p => (p.company_id || DEFAULT_COMPANY_ID) !== targetId);
    store.zoho_projects = [...others, ...stamped];
    saveLocalData(store);
  },

  async getZohoContacts(companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase
          .from('zoho_contacts_cache')
          .select('*')
          .eq('company_id', targetId);
        if (!error && data && data.length) return data;
      } catch (err) {
        console.warn('Supabase contacts query notice:', err.message);
      }
    }
    const store = loadLocalData();
    return (store.zoho_contacts || []).filter(c => (c.company_id || DEFAULT_COMPANY_ID) === targetId);
  },

  async setZohoContacts(contacts, companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const stamped = (contacts || []).map(c => ({
      ...c,
      company_id: targetId,
      contact_id: String(c.contact_id)
    }));

    const live = await ensureLiveSupabase();
    if (live) {
      try {
        for (let i = 0; i < stamped.length; i += 100) {
          await supabase.from('zoho_contacts_cache').upsert(stamped.slice(i, i + 100));
        }
      } catch (err) {
        console.warn('Supabase contacts upsert notice:', err.message);
      }
    }
    const store = loadLocalData();
    const others = (store.zoho_contacts || []).filter(c => (c.company_id || DEFAULT_COMPANY_ID) !== targetId);
    store.zoho_contacts = [...others, ...stamped];
    saveLocalData(store);
  },

  async addSyncLog(type, status, details = {}, errorMessage = null, companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const log = {
      id: 'log-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      company_id: targetId,
      sync_type: type,
      status,
      details,
      error_message: errorMessage,
      created_at: new Date().toISOString()
    };
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        await resilientSupabaseWrite('sync_logs', 'upsert', log);
      } catch {}
    }
    const store = loadLocalData();
    if (!Array.isArray(store.sync_logs)) store.sync_logs = [];
    store.sync_logs.unshift(log);
    if (store.sync_logs.length > 200) store.sync_logs = store.sync_logs.slice(0, 200);
    saveLocalData(store);
    return log;
  },

  async getSyncLogs(companyId = DEFAULT_COMPANY_ID) {
    const targetId = companyId || DEFAULT_COMPANY_ID;
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase
          .from('sync_logs')
          .select('*')
          .eq('company_id', targetId)
          .order('created_at', { ascending: false })
          .limit(50);
        if (!error && data) return data;
      } catch {}
    }
    const store = loadLocalData();
    return (store.sync_logs || []).filter(l => (l.company_id || DEFAULT_COMPANY_ID) === targetId).slice(0, 50);
  }
};

module.exports = { db, supabase, isLiveSupabase, DEFAULT_COMPANY_ID, SUPER_ADMIN_EMAIL, isSuperAdminUser };
