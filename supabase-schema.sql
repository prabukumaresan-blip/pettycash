-- ==============================================================================
-- PETTY CASH MANAGEMENT SYSTEM — MULTI-COMPANY SUPABASE POSTGRESQL SCHEMA
-- Supports Multiple Companies with Independent Zoho Books Accounts/Orgs
-- Export-Gated Zoho Sync + Per-Company Branding, Currency & Balance Tracking
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. COMPANIES (TENANTS) & PER-COMPANY ZOHO BOOKS CREDENTIALS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    logo_url TEXT,
    currency_code TEXT NOT NULL DEFAULT 'OMR',
    currency_decimals SMALLINT NOT NULL DEFAULT 3,
    -- Dedicated Zoho Books OAuth 2.0 & Org configuration per company
    zoho_client_id TEXT,
    zoho_client_secret TEXT,
    zoho_redirect_uri TEXT,
    zoho_access_token TEXT,
    zoho_refresh_token TEXT,
    zoho_token_expires_at TIMESTAMPTZ,
    zoho_organization_id TEXT,
    zoho_organization_name TEXT,
    zoho_dc_region TEXT NOT NULL DEFAULT 'com', -- 'com', 'in', 'eu', 'com.au', 'jp', 'ca'
    zoho_default_expense_account_id TEXT,
    zoho_default_expense_account_name TEXT DEFAULT 'Other Expenses',
    zoho_is_connected BOOLEAN NOT NULL DEFAULT false,
    zoho_mock_mode BOOLEAN NOT NULL DEFAULT false,
    zoho_last_sync_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed default companies (Bright Flowers Trading LLC & DIMAH AL RAEDAH TRADING LLC)
INSERT INTO companies (
    id, name, code, logo_url, currency_code, currency_decimals,
    zoho_organization_id, zoho_organization_name,
    zoho_default_expense_account_id, zoho_default_expense_account_name,
    zoho_dc_region, zoho_mock_mode, zoho_is_connected, is_active
)
VALUES
(
    'comp-bright-flowers', 'Bright Flowers Trading LLC', 'BFT', '/logo-192.png',
    'OMR', 3, '771750431', 'Bright Flowers Trading LLC',
    '3095712000000000460', 'Other Expenses',
    'com', false, false, true
),
(
    'comp-dimah-al-raedah', 'DIMAH AL RAEDAH TRADING LLC', 'DAR', NULL,
    'OMR', 3, '745487428', 'DIMAH AL RAEDAH TRADING LLC',
    NULL, 'Other Expenses',
    'com', false, false, true
)
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. LEGACY SINGLE-ROW ZOHO CONFIG (Kept for backward compatibility)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS zoho_config (
    id INT PRIMARY KEY DEFAULT 1,
    client_id TEXT,
    client_secret TEXT,
    redirect_uri TEXT,
    access_token TEXT,
    refresh_token TEXT,
    token_expires_at TIMESTAMPTZ,
    organization_id TEXT,
    organization_name TEXT,
    dc_region TEXT DEFAULT 'com',
    is_connected BOOLEAN DEFAULT false,
    mock_mode BOOLEAN DEFAULT true,
    auto_sync_interval_mins INT DEFAULT 15,
    last_sync_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT single_row_config CHECK (id = 1)
);

-- ------------------------------------------------------------------------------
-- 3. ZOHO BOOKS CACHED DATA (SCOPED BY company_id)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS zoho_accounts_cache (
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_code TEXT,
    account_type TEXT NOT NULL, -- 'expense', 'cash', 'bank', 'other_current_asset'
    current_balance NUMERIC(14,3) DEFAULT 0,
    is_active BOOLEAN DEFAULT true,
    last_synced TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (company_id, account_id)
);

CREATE TABLE IF NOT EXISTS zoho_projects_cache (
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL,
    project_name TEXT NOT NULL,
    project_code TEXT,
    customer_id TEXT,
    customer_name TEXT,
    status TEXT DEFAULT 'active',
    last_synced TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (company_id, project_id)
);

CREATE TABLE IF NOT EXISTS zoho_contacts_cache (
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL,
    contact_name TEXT NOT NULL,
    contact_type TEXT NOT NULL, -- 'customer', 'vendor'
    company_name TEXT,
    email TEXT,
    last_synced TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (company_id, contact_id)
);

-- ------------------------------------------------------------------------------
-- 4. EMPLOYEES & PETTY CASH WALLETS (Strictly 1 company per user, except Super Admin)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    auth_user_id UUID,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    employee_code TEXT NOT NULL,
    password TEXT,
    role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin', 'employee', 'manager')),
    is_super_admin BOOLEAN NOT NULL DEFAULT false,
    petty_cash_account_id TEXT,
    petty_cash_account_name TEXT,
    initial_float NUMERIC(14,3) NOT NULL DEFAULT 0,
    zoho_balance NUMERIC(14,3) NOT NULL DEFAULT 0,
    current_balance NUMERIC(14,3) NOT NULL DEFAULT 0,
    default_project_id TEXT,
    default_project_name TEXT,
    department TEXT DEFAULT 'Operations',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 5. PETTY CASH TOP-UPS / REPLENISHMENTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS petty_cash_topups (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    topup_date DATE NOT NULL DEFAULT CURRENT_DATE,
    amount NUMERIC(14,3) NOT NULL CHECK (amount > 0),
    payment_mode TEXT DEFAULT 'Bank Transfer',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 6. PETTY CASH EXPENSES (Export-Gated Zoho Sync, Scoped by company_id)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    employee_name TEXT,
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    amount NUMERIC(14,3) NOT NULL CHECK (amount > 0),
    category_id TEXT NOT NULL,
    category_name TEXT NOT NULL DEFAULT 'Other Expenses',
    paid_through_account_id TEXT,
    paid_through_account_name TEXT,
    description TEXT NOT NULL,
    project_id TEXT,
    project_name TEXT,
    customer_id TEXT,
    customer_name TEXT,
    cost_center TEXT,
    invoice_number TEXT,
    receipt_url TEXT,
    receipt_file_name TEXT,
    zoho_journal_id TEXT,
    zoho_journal_number TEXT,
    sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending', 'not_synced', 'synced', 'failed', 'modified')),
    sync_error TEXT,
    last_synced_at TIMESTAMPTZ,
    added_to_report BOOLEAN NOT NULL DEFAULT false,
    added_to_report_at TIMESTAMPTZ,
    is_exported BOOLEAN NOT NULL DEFAULT false,
    exported_at TIMESTAMPTZ,
    report_id TEXT,
    recall_status TEXT,
    recall_reason TEXT,
    recall_requested_at TIMESTAMPTZ,
    recall_requested_by TEXT,
    recall_reviewed_by TEXT,
    recall_reviewed_at TIMESTAMPTZ,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 7. AUDIT & SYNC LOGS (SCOPED BY company_id)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_logs (
    id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
    company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers' REFERENCES companies(id) ON DELETE CASCADE,
    sync_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('success', 'failure', 'warning', 'info')),
    details JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 8. IDEMPOTENT MIGRATION FOR EXISTING SINGLE-COMPANY SUPABASE DEPLOYMENTS
-- ------------------------------------------------------------------------------
ALTER TABLE employees ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE employees ADD COLUMN IF NOT EXISTS password TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS zoho_balance NUMERIC(14,3);

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS employee_name TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_through_account_id TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_through_account_name TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS added_to_report BOOLEAN DEFAULT false;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS added_to_report_at TIMESTAMPTZ;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS is_exported BOOLEAN DEFAULT false;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS exported_at TIMESTAMPTZ;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS report_id TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_status TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_reason TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_requested_at TIMESTAMPTZ;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_requested_by TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_reviewed_by TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS recall_reviewed_at TIMESTAMPTZ;

ALTER TABLE petty_cash_topups ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE zoho_accounts_cache ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE zoho_accounts_cache ADD COLUMN IF NOT EXISTS current_balance NUMERIC(14,3) DEFAULT 0;
ALTER TABLE zoho_projects_cache ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE zoho_contacts_cache ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';
ALTER TABLE sync_logs ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'comp-bright-flowers';

-- Promote Kumaresan to Super Admin
UPDATE employees SET is_super_admin = true WHERE lower(email) = 'kumaresan@company.com';

-- Copy existing zoho_config into comp-bright-flowers if not yet populated
UPDATE companies c
SET
    zoho_client_id = COALESCE(NULLIF(c.zoho_client_id, ''), z.client_id),
    zoho_client_secret = COALESCE(NULLIF(c.zoho_client_secret, ''), z.client_secret),
    zoho_redirect_uri = COALESCE(NULLIF(c.zoho_redirect_uri, ''), z.redirect_uri),
    zoho_access_token = COALESCE(NULLIF(c.zoho_access_token, ''), z.access_token),
    zoho_refresh_token = COALESCE(NULLIF(c.zoho_refresh_token, ''), z.refresh_token),
    zoho_token_expires_at = COALESCE(c.zoho_token_expires_at, z.token_expires_at),
    zoho_organization_id = COALESCE(NULLIF(c.zoho_organization_id, ''), z.organization_id),
    zoho_organization_name = COALESCE(NULLIF(c.zoho_organization_name, ''), z.organization_name),
    zoho_dc_region = COALESCE(NULLIF(c.zoho_dc_region, ''), z.dc_region, 'com'),
    zoho_is_connected = COALESCE(z.is_connected, c.zoho_is_connected),
    zoho_mock_mode = COALESCE(z.mock_mode, c.zoho_mock_mode),
    zoho_last_sync_at = COALESCE(z.last_sync_at, c.zoho_last_sync_at)
FROM zoho_config z
WHERE c.id = 'comp-bright-flowers' AND z.id = 1;

-- Connect DIMAH AL RAEDAH TRADING LLC (Org ID 745487428) using the same Zoho OAuth account
UPDATE companies d
SET
    zoho_client_id = COALESCE(NULLIF(d.zoho_client_id, ''), b.zoho_client_id),
    zoho_client_secret = COALESCE(NULLIF(d.zoho_client_secret, ''), b.zoho_client_secret),
    zoho_redirect_uri = COALESCE(NULLIF(d.zoho_redirect_uri, ''), b.zoho_redirect_uri),
    zoho_access_token = COALESCE(NULLIF(d.zoho_access_token, ''), b.zoho_access_token),
    zoho_refresh_token = COALESCE(NULLIF(d.zoho_refresh_token, ''), b.zoho_refresh_token),
    zoho_token_expires_at = COALESCE(d.zoho_token_expires_at, b.zoho_token_expires_at),
    zoho_organization_id = '745487428',
    zoho_organization_name = 'DIMAH AL RAEDAH TRADING LLC',
    zoho_dc_region = COALESCE(NULLIF(d.zoho_dc_region, ''), b.zoho_dc_region, 'com'),
    zoho_is_connected = COALESCE(b.zoho_is_connected, d.zoho_is_connected),
    zoho_mock_mode = false
FROM companies b
WHERE d.id = 'comp-dimah-al-raedah' AND b.id = 'comp-bright-flowers';

-- ------------------------------------------------------------------------------
-- 9. PERFORMANCE INDEXES (MULTI-TENANT COMPOSITE INDEXES)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_employees_company ON employees (company_id, is_active);
CREATE INDEX IF NOT EXISTS idx_expenses_company_export_date ON expenses (company_id, is_exported, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_company_employee ON expenses (company_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_expenses_company_report ON expenses (company_id, report_id) WHERE report_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_zoho_accounts_company ON zoho_accounts_cache (company_id, account_name);
CREATE INDEX IF NOT EXISTS idx_zoho_projects_company ON zoho_projects_cache (company_id, project_name);
CREATE INDEX IF NOT EXISTS idx_zoho_contacts_company ON zoho_contacts_cache (company_id);
CREATE INDEX IF NOT EXISTS idx_sync_logs_company_created ON sync_logs (company_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 10. ROW LEVEL SECURITY (RLS) POLICIES
-- ------------------------------------------------------------------------------
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE petty_cash_topups ENABLE ROW LEVEL SECURITY;
ALTER TABLE zoho_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE zoho_accounts_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE zoho_projects_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE zoho_contacts_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'companies', 'employees', 'expenses', 'petty_cash_topups',
        'zoho_config', 'zoho_accounts_cache', 'zoho_projects_cache',
        'zoho_contacts_cache', 'sync_logs'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "Service role and app access" ON %I', tbl);
        EXECUTE format('CREATE POLICY "Service role and app access" ON %I FOR ALL USING (true) WITH CHECK (true)', tbl);
    END LOOP;
END $$;
