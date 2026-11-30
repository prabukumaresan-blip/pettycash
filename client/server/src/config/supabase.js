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

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';

let supabase = null;
let isLiveSupabase = false;
let checkPromise = null;
let lastCheckTime = 0;
let lastFailTime = 0;
const FAIL_COOLDOWN = 10 * 60 * 1000; // 10 minutes backoff if Supabase is unreachable

async function ensureLiveSupabase() {
  if (isLiveSupabase) return true;
  if (!supabase) return false;
  const now = Date.now();
  if (lastFailTime && (now - lastFailTime < FAIL_COOLDOWN)) {
    return false; // Fast return without blocking on unreachable host
  }
  if (checkPromise && (now - lastCheckTime < 10000)) {
    return await checkPromise;
  }
  lastCheckTime = now;

  checkPromise = (async () => {
    try {
      // Strict 1200ms timeout on ping to prevent hanging DNS/network resolution
      const pingPromise = supabase.from('employees').select('id').limit(1);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Supabase ping timeout')), 1200)
      );

      const res = await Promise.race([pingPromise, timeoutPromise]);
      isLiveSupabase = !res.error;
      if (!isLiveSupabase) lastFailTime = Date.now();
      return isLiveSupabase;
    } catch {
      isLiveSupabase = false;
      lastFailTime = Date.now();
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
          fs.writeFileSync(DB_FILE, JSON.stringify(defaultBundledJson, null, 2), 'utf-8');
          return defaultBundledJson;
        } catch {}
      }
      if (fs.existsSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE)) {
        try {
          const bundledRaw = fs.readFileSync(/*turbopackIgnore: true*/ BUNDLED_DB_FILE, 'utf-8');
          fs.writeFileSync(DB_FILE, bundledRaw, 'utf-8');
          return JSON.parse(bundledRaw);
        } catch (copyErr) {
          console.warn('Could not copy bundled DB_FILE:', copyErr.message);
        }
      }
      try {
        fs.writeFileSync(DB_FILE, JSON.stringify(initialSeedData, null, 2), 'utf-8');
      } catch (wErr) {
        console.warn('Could not initialize local DB_FILE:', wErr.message);
      }
      return initialSeedData;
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

    return parsed;
  } catch (err) {
    console.error('Error loading local data store:', err.message);
    return initialSeedData;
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

// Unified Database Access Layer
const db = {
  get isLive() {
    return isLiveSupabase;
  },
  supabase,

  async getZohoConfig() {
    let cfg = null;
    if (isLiveSupabase) {
      const { data, error } = await supabase.from('zoho_config').select('*').eq('id', 1).single();
      if (!error && data) cfg = data;
    }
    if (!cfg) {
      const store = loadLocalData();
      cfg = store.zoho_config;
    }
    // Always let active process.env override client_id, client_secret, org_id, and dc_region if provided
    return {
      ...cfg,
      client_id: process.env.ZOHO_CLIENT_ID || cfg?.client_id,
      client_secret: process.env.ZOHO_CLIENT_SECRET || cfg?.client_secret,
      redirect_uri: process.env.ZOHO_REDIRECT_URI || cfg?.redirect_uri,
      organization_id: process.env.ZOHO_ORG_ID || cfg?.organization_id,
      dc_region: process.env.ZOHO_DC || cfg?.dc_region || 'com',
      refresh_token: process.env.ZOHO_REFRESH_TOKEN || cfg?.refresh_token
    };
  },

  async updateZohoConfig(updates) {
    if (isLiveSupabase) {
      await supabase.from('zoho_config').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', 1);
    }
    const store = loadLocalData();
    store.zoho_config = { ...store.zoho_config, ...updates, updated_at: new Date().toISOString() };
    saveLocalData(store);
    return store.zoho_config;
  },

  async getEmployees() {
    const live = await ensureLiveSupabase();
    if (live) {
      const { data, error } = await supabase.from('employees').select('*').order('name');
      if (!error && data && data.length) return data;
    }
    const store = loadLocalData();
    return store.employees;
  },

  async getEmployeeById(id) {
    const live = await ensureLiveSupabase();
    if (live) {
      const { data, error } = await supabase.from('employees').select('*').eq('id', id).single();
      if (!error && data) return data;
    }
    const store = loadLocalData();
    return store.employees.find(e => e.id === id);
  },

  async saveEmployee(employee) {
    const live = await ensureLiveSupabase();
    if (live) {
      const { data, error } = await supabase.from('employees').upsert(employee).select().single();
      if (!error && data) return data;
    }
    const store = loadLocalData();
    const idx = store.employees.findIndex(e => e.id === employee.id);
    if (idx >= 0) {
      store.employees[idx] = { ...store.employees[idx], ...employee, updated_at: new Date().toISOString() };
    } else {
      const startFloat = employee.initial_float !== undefined ? employee.initial_float : 1000;
      store.employees.push({
        ...employee,
        initial_float: startFloat,
        current_balance: startFloat,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
    saveLocalData(store);
    
    // Recalculate balance if it was an update and expenses might exist
    if (idx >= 0) {
      await this.recalculateBalance(employee.id);
      return this.getEmployeeById(employee.id);
    }
    
    return store.employees[store.employees.length - 1];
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
    const store = loadLocalData();
    const emp = store.employees.find(e => e.id === employeeId);
    if (!emp) return;

    // Do NOT recalculate or overwrite balance for employees linked to a Zoho Books petty cash account.
    // The balance is strictly controlled by Zoho Books live closing balance.
    if (emp.petty_cash_account_id) {
      return;
    }

    const totalSpent = store.expenses
      .filter(ex => ex.employee_id === employeeId)
      .reduce((sum, ex) => sum + parseFloat(ex.amount || 0), 0);

    emp.current_balance = (parseFloat(emp.initial_float || 0) - totalSpent);
    saveLocalData(store);

    const live = await ensureLiveSupabase();
    if (live) {
      try {
        await supabase.from('employees').update({ current_balance: emp.current_balance }).eq('id', employeeId);
      } catch {}
    }
  },

  async updateEmployeeBalance(employeeId, newBalance) {
    const store = loadLocalData();
    const emp = store.employees.find(e => e.id === employeeId);
    if (emp) {
      emp.current_balance = parseFloat(newBalance);
      emp.updated_at = new Date().toISOString();
      saveLocalData(store);
    }

    const live = await ensureLiveSupabase();
    if (live) {
      await supabase.from('employees').update({ current_balance: parseFloat(newBalance) }).eq('id', employeeId);
    }
  },

  async getExpenses(filters = {}) {
    let list = [];
    const live = await ensureLiveSupabase();
    if (live) {
      let query = supabase.from('expenses').select('*').order('expense_date', { ascending: false });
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
        if (filters.search) {
          const s = filters.search.toLowerCase();
          return data.filter(e =>
            (e.description && e.description.toLowerCase().includes(s)) ||
            (e.category_name && e.category_name.toLowerCase().includes(s)) ||
            (e.employee_name && e.employee_name.toLowerCase().includes(s)) ||
            (e.invoice_number && e.invoice_number.toLowerCase().includes(s))
          );
        }
        return data;
      }
    }
    const store = loadLocalData();
      list = [...store.expenses];
      if (filters.employee_id) {
        const targetEmp = (store.employees || []).find(emp => emp.id === filters.employee_id);
        const empName = targetEmp?.name?.toLowerCase().trim();
        list = list.filter(e =>
          e.employee_id === filters.employee_id ||
          (empName && e.employee_name && e.employee_name.toLowerCase().trim() === empName)
        );
      }
      if (filters.project_id) list = list.filter(e => e.project_id === filters.project_id);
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
          (e.invoice_number && e.invoice_number.toLowerCase().includes(s))
        );
      }
      // Ensure returned list is cleanly deduplicated by zoho_journal_id
      const seenZoho = new Set();
      list = list.filter((e) => {
        if (!e.zoho_journal_id) return true;
        const zid = String(e.zoho_journal_id);
        if (seenZoho.has(zid)) return false;
        seenZoho.add(zid);
        return true;
      });
      list.sort((a, b) => new Date(b.expense_date) - new Date(a.expense_date));
      return list;
  },

  async getExpenseById(id) {
    if (isLiveSupabase) {
      const { data } = await supabase.from('expenses').select('*').or(`id.eq.${id},zoho_journal_id.eq.${id}`).single();
      if (data) return data;
    }
    const store = loadLocalData();
    return store.expenses.find(e => 
      String(e.id) === String(id) || 
      (e.zoho_journal_id && String(e.zoho_journal_id) === String(id)) ||
      (e.invoice_number && String(e.invoice_number) === String(id))
    );
  },

  async saveExpense(expense) {
    const store = loadLocalData();
    const emp = store.employees.find(e => e.id === expense.employee_id);
    if (emp) {
      expense.employee_name = emp.name;
    }

    // Match existing by exact id first, then zoho_journal_id, then (employee_id + invoice_number)
    const existing = store.expenses.find(e => 
      (expense.id && e.id === expense.id) || 
      (expense.zoho_journal_id && e.zoho_journal_id && String(e.zoho_journal_id) === String(expense.zoho_journal_id)) ||
      (expense.employee_id && expense.invoice_number && e.employee_id === expense.employee_id && e.invoice_number && String(e.invoice_number) === String(expense.invoice_number))
    );

    if (existing) {
      // If incoming expense has a different ID (e.g. Zoho ID vs local exp- ID), adopt the local ID or preserve consistency
      if (!expense.id) {
        expense.id = existing.id;
      }
      if (expense.added_to_report === undefined && existing.added_to_report !== undefined) {
        expense.added_to_report = existing.added_to_report;
        expense.added_to_report_at = existing.added_to_report_at;
      }
      if (expense.is_exported === undefined && existing.is_exported !== undefined) {
        expense.is_exported = existing.is_exported;
        expense.exported_at = existing.exported_at;
      }
      if (!expense.report_id && existing.report_id) {
        expense.report_id = existing.report_id;
      }
      if (expense.recall_status === undefined && existing.recall_status !== undefined) {
        expense.recall_status = existing.recall_status;
        expense.recall_reason = existing.recall_reason;
        expense.recall_requested_at = existing.recall_requested_at;
        expense.recall_requested_by = existing.recall_requested_by;
        expense.recall_reviewed_by = existing.recall_reviewed_by;
        expense.recall_reviewed_at = existing.recall_reviewed_at;
      }
      if (!expense.project_id && existing.project_id) {
        expense.project_id = existing.project_id;
      }
      if (!expense.project_name && existing.project_name) {
        expense.project_name = existing.project_name;
      }
      if (!expense.invoice_number && existing.invoice_number) {
        expense.invoice_number = existing.invoice_number;
      }
      if (!expense.receipt_url && existing.receipt_url) {
        expense.receipt_url = existing.receipt_url;
      }
      if (!expense.receipt_file_name && existing.receipt_file_name) {
        expense.receipt_file_name = existing.receipt_file_name;
      }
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
    }

    // Resolve project_name from cached projects if missing
    if (store.zoho_projects && (!expense.project_name || !expense.project_id)) {
      if (expense.project_id && !expense.project_name) {
        const p = store.zoho_projects.find(proj => String(proj.project_id) === String(expense.project_id));
        if (p) expense.project_name = p.project_name;
      } else if (!expense.project_id && expense.customer_id) {
        const p = store.zoho_projects.find(proj => String(proj.customer_id) === String(expense.customer_id));
        if (p) {
          expense.project_id = p.project_id;
          expense.project_name = p.project_name;
        }
      }
    }

    if (isLiveSupabase) {
      const allowedCols = [
        'id', 'employee_id', 'employee_name', 'expense_date', 'amount',
        'category_id', 'category_name', 'description', 'project_id',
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

      const { data, error } = await supabase.from('expenses').upsert(dbExpense).select().single();
      if (!error && data) {
        // Keep local store in sync with Supabase
        if (existing) {
          Object.assign(existing, expense, data, { updated_at: new Date().toISOString() });
        } else {
          store.expenses.unshift({ ...expense, ...data, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        }
        saveLocalData(store);
        await this.recalculateBalance(expense.employee_id);
        return existing || store.expenses[0];
      } else if (error) {
        console.warn('⚠️ Supabase expense upsert notice:', error.message);
      }
    }

    if (existing) {
      Object.assign(existing, expense, {
        id: existing.id || expense.id,
        updated_at: new Date().toISOString()
      });
      // Synchronize any sister records sharing the same zoho_journal_id
      if (existing.zoho_journal_id) {
        store.expenses.forEach(e => {
          if (e !== existing && e.zoho_journal_id && String(e.zoho_journal_id) === String(existing.zoho_journal_id)) {
            if (expense.added_to_report !== undefined) {
              e.added_to_report = expense.added_to_report;
              e.added_to_report_at = expense.added_to_report_at;
            }
            if (expense.is_exported !== undefined) {
              e.is_exported = expense.is_exported;
              e.exported_at = expense.exported_at;
            }
          }
        });
      }
    } else {
      store.expenses.unshift({
        ...expense,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }
    saveLocalData(store);
    await this.recalculateBalance(expense.employee_id);
    return existing || store.expenses[0];
  },

  async saveExpensesBatch(expensesList = []) {
    if (!Array.isArray(expensesList) || expensesList.length === 0) return [];
    const store = loadLocalData();
    const empMap = new Map((store.employees || []).map(e => [e.id, e.name]));
    const affectedEmployeeIds = new Set();
    const processedList = [];

    // Map existing expenses by authoritative identifiers (objects, not fragile array indices)
    const existingByZohoId = new Map();
    const existingById = new Map();
    const existingByEmpAndInvoice = new Map();

    store.expenses.forEach((e) => {
      if (e.zoho_journal_id) existingByZohoId.set(String(e.zoho_journal_id), e);
      if (e.id) existingById.set(String(e.id), e);
      if (e.employee_id && e.invoice_number) existingByEmpAndInvoice.set(`${e.employee_id}_${e.invoice_number}`, e);
    });

    const toInsert = [];

    for (const exp of expensesList) {
      const expense = { ...exp };
      if (empMap.has(expense.employee_id)) {
        expense.employee_name = empMap.get(expense.employee_id);
      }

      // Find existing
      let existing = null;
      if (expense.zoho_journal_id && existingByZohoId.has(String(expense.zoho_journal_id))) {
        existing = existingByZohoId.get(String(expense.zoho_journal_id));
      } else if (expense.id && existingById.has(String(expense.id))) {
        existing = existingById.get(String(expense.id));
      } else if (expense.employee_id && expense.invoice_number && existingByEmpAndInvoice.has(`${expense.employee_id}_${expense.invoice_number}`)) {
        existing = existingByEmpAndInvoice.get(`${expense.employee_id}_${expense.invoice_number}`);
      }

      if (existing) {
        if (!expense.id) expense.id = existing.id;
        // CRITICAL: Preserve local reporting and export workflow flags from existing expense!
        // Zoho Books sync NEVER manages added_to_report or is_exported - do not let sync clobber them!
        expense.added_to_report = existing.added_to_report !== undefined ? existing.added_to_report : (expense.added_to_report || false);
        expense.added_to_report_at = existing.added_to_report ? (existing.added_to_report_at || expense.added_to_report_at || null) : null;
        expense.is_exported = existing.is_exported !== undefined ? existing.is_exported : (expense.is_exported || false);
        expense.exported_at = existing.is_exported ? (existing.exported_at || expense.exported_at || null) : null;
        expense.report_id = existing.report_id || expense.report_id || null;
        expense.recall_status = existing.recall_status !== undefined ? existing.recall_status : (expense.recall_status || null);
        expense.recall_reason = existing.recall_reason !== undefined ? existing.recall_reason : (expense.recall_reason || null);
        expense.recall_requested_at = existing.recall_requested_at !== undefined ? existing.recall_requested_at : (expense.recall_requested_at || null);
        expense.recall_requested_by = existing.recall_requested_by !== undefined ? existing.recall_requested_by : (expense.recall_requested_by || null);
        expense.recall_reviewed_by = existing.recall_reviewed_by !== undefined ? existing.recall_reviewed_by : (expense.recall_reviewed_by || null);
        expense.recall_reviewed_at = existing.recall_reviewed_at !== undefined ? existing.recall_reviewed_at : (expense.recall_reviewed_at || null);

        if (!expense.project_id && existing.project_id) expense.project_id = existing.project_id;
        if (!expense.project_name && existing.project_name) expense.project_name = existing.project_name;
        if (!expense.invoice_number && existing.invoice_number) expense.invoice_number = existing.invoice_number;
        if (!expense.receipt_url && existing.receipt_url) expense.receipt_url = existing.receipt_url;
        if (!expense.receipt_file_name && existing.receipt_file_name) expense.receipt_file_name = existing.receipt_file_name;

        Object.assign(existing, expense, {
          id: existing.id || expense.id,
          added_to_report: expense.added_to_report,
          added_to_report_at: expense.added_to_report_at,
          is_exported: expense.is_exported,
          exported_at: expense.exported_at,
          report_id: expense.report_id,
          recall_status: expense.recall_status,
          updated_at: new Date().toISOString()
        });
        processedList.push(existing);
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

        // Resolve project_name if missing
        if (store.zoho_projects && (!expense.project_name || !expense.project_id)) {
          if (expense.project_id && !expense.project_name) {
            const p = store.zoho_projects.find(proj => String(proj.project_id) === String(expense.project_id));
            if (p) expense.project_name = p.project_name;
          } else if (!expense.project_id && expense.customer_id) {
            const p = store.zoho_projects.find(proj => String(proj.customer_id) === String(expense.customer_id));
            if (p) {
              expense.project_id = p.project_id;
              expense.project_name = p.project_name;
            }
          }
        }

        const newExp = {
          ...expense,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        toInsert.push(newExp);
        processedList.push(newExp);

        // Keep lookup maps fresh
        if (newExp.zoho_journal_id) existingByZohoId.set(String(newExp.zoho_journal_id), newExp);
        if (newExp.id) existingById.set(String(newExp.id), newExp);
        if (newExp.employee_id && newExp.invoice_number) existingByEmpAndInvoice.set(`${newExp.employee_id}_${newExp.invoice_number}`, newExp);
      }

      if (expense.employee_id) {
        affectedEmployeeIds.add(expense.employee_id);
      }
    }

    if (toInsert.length > 0) {
      store.expenses.unshift(...toInsert);
    }

    saveLocalData(store);

    if (isLiveSupabase) {
      const allowedCols = [
        'id', 'employee_id', 'employee_name', 'expense_date', 'amount',
        'category_id', 'category_name', 'description', 'project_id',
        'project_name', 'customer_id', 'customer_name', 'cost_center',
        'invoice_number', 'receipt_url', 'receipt_file_name',
        'zoho_journal_id', 'zoho_journal_number', 'sync_status',
        'sync_error', 'last_synced_at', 'created_by', 'added_to_report',
        'added_to_report_at', 'is_exported', 'exported_at', 'report_id', 'recall_status',
        'recall_reason', 'recall_requested_at', 'recall_requested_by',
        'recall_reviewed_by', 'recall_reviewed_at'
      ];
      try {
        const dbBatch = processedList.map(exp => {
          const item = {};
          allowedCols.forEach(col => {
            if (exp[col] !== undefined) item[col] = exp[col];
          });
          return item;
        });
        await supabase.from('expenses').upsert(dbBatch);
      } catch (err) {
        console.warn('Supabase batch upsert notice:', err.message);
      }
    }

    for (const empId of affectedEmployeeIds) {
      await this.recalculateBalance(empId);
    }

    return processedList;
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
    if (!store.deleted_expense_ids.includes(strId)) {
      store.deleted_expense_ids.push(strId);
    }
    if (exp?.id && !store.deleted_expense_ids.includes(String(exp.id))) {
      store.deleted_expense_ids.push(String(exp.id));
    }
    if (exp?.zoho_journal_id && !store.deleted_expense_ids.includes(String(exp.zoho_journal_id))) {
      store.deleted_expense_ids.push(String(exp.zoho_journal_id));
    }

    if (isLiveSupabase) {
      try {
        await supabase.from('expenses').delete().or(`id.eq.${id},zoho_journal_id.eq.${id}`);
      } catch {}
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

  async getZohoAccounts() {
    const live = await ensureLiveSupabase();
    if (live) {
      const { data, error } = await supabase.from('zoho_accounts_cache').select('*').order('account_name', { ascending: true });
      if (!error && data && data.length) return data;
    }
    const store = loadLocalData();
    const accounts = [...(store.zoho_accounts || [])];
    accounts.sort((a, b) => (a.account_name || '').localeCompare(b.account_name || ''));
    return accounts;
  },

  async setZohoAccounts(accounts) {
    if (isLiveSupabase) {
      try {
        const allowed = accounts.map(a => ({
          account_id: String(a.account_id),
          account_name: a.account_name,
          account_code: a.account_code || '',
          account_type: a.account_type,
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
    store.zoho_accounts = accounts;
    saveLocalData(store);
  },

  async getZohoProjects() {
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase.from('zoho_projects_cache').select('*');
        if (!error && data && data.length) return data;
      } catch (err) {
        console.warn('Supabase projects query notice:', err.message);
      }
    }
    const store = loadLocalData();
    return store.zoho_projects || [];
  },

  async setZohoProjects(projects) {
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        await supabase.from('zoho_projects_cache').upsert(projects);
      } catch (err) {
        console.warn('Supabase projects upsert notice:', err.message);
      }
    }
    const store = loadLocalData();
    store.zoho_projects = projects;
    saveLocalData(store);
  },

  async getZohoContacts() {
    const live = await ensureLiveSupabase();
    if (live) {
      try {
        const { data, error } = await supabase.from('zoho_contacts_cache').select('*');
        if (!error && data && data.length) return data;
      } catch (err) {
        console.warn('Supabase contacts query notice:', err.message);
      }
    }
    const store = loadLocalData();
    return store.zoho_contacts || [];
  },

  async setZohoContacts(contacts) {
    if (isLiveSupabase) {
      try {
        await supabase.from('zoho_contacts_cache').upsert(contacts);
      } catch (err) {
        console.warn('Supabase contacts upsert notice:', err.message);
      }
    }
    const store = loadLocalData();
    store.zoho_contacts = contacts;
    saveLocalData(store);
  },

  async addSyncLog(type, status, details = {}, errorMessage = null) {
    const log = {
      id: 'log-' + Date.now(),
      sync_type: type,
      status,
      details,
      error_message: errorMessage,
      created_at: new Date().toISOString()
    };
    if (isLiveSupabase) {
      await supabase.from('sync_logs').insert(log);
    }
    const store = loadLocalData();
    store.sync_logs.unshift(log);
    if (store.sync_logs.length > 50) store.sync_logs = store.sync_logs.slice(0, 50);
    saveLocalData(store);
    return log;
  },

  async getSyncLogs() {
    if (isLiveSupabase) {
      const { data } = await supabase.from('sync_logs').select('*').order('created_at', { ascending: false }).limit(30);
      if (data) return data;
    }
    const store = loadLocalData();
    return store.sync_logs;
  }
};

module.exports = { db, supabase, isLiveSupabase };
