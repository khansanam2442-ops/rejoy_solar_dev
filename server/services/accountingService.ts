import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type mysql from 'mysql2/promise';
import { roundQty4 } from '../utils/units';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const toSqlDate = (val: any): string | null => {
  if (!val) return null;
  if (val instanceof Date) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }
  const s = String(val).trim();
  if (!s) return null;
  if (s.includes('T')) return s.split('T')[0];
  return s.length >= 10 ? s.slice(0, 10) : s;
};

const todaySql = (): string => new Date().toISOString().slice(0, 10);

const randHex = (bytes = 3): string => crypto.randomBytes(bytes).toString('hex').toUpperCase();
const randDigits = (digits = 4): number => crypto.randomInt(Math.pow(10, digits - 1), Math.pow(10, digits));

const DEFAULT_COA = [
  { id: 'acc-1010', code: '1010', name: 'Cash in Hand (Petty Cash)', account_type: 'ASSET', sub_type: 'Cash', is_system: 1, description: 'Physical office & site petty cash register' },
  { id: 'acc-1020', code: '1020', name: 'Primary Current Bank Account', account_type: 'ASSET', sub_type: 'Bank', is_system: 1, description: 'Primary operating corporate bank account' },
  { id: 'acc-1090', code: '1090', name: 'Unidentified Funds Clearing', account_type: 'ASSET', sub_type: 'Current Asset', is_system: 1, description: 'Temporary holding clearing account for unidentified receipts pending bank verification' },
  { id: 'acc-1100', code: '1100', name: 'Accounts Receivable (Sundry Debtors)', account_type: 'ASSET', sub_type: 'Current Asset', is_system: 1, description: 'Customer EPC milestone & sales receivables' },
  { id: 'acc-1150', code: '1150', name: 'Input GST Credit (ITC Receivable)', account_type: 'ASSET', sub_type: 'Tax Asset', is_system: 1, description: 'Eligible CGST/SGST/IGST Input Tax Credit on purchases' },
  { id: 'acc-1200', code: '1200', name: 'Solar Inventory & Stock-in-Hand', account_type: 'ASSET', sub_type: 'Inventory', is_system: 1, description: 'Modules, inverters, BOS & warehouse stock valuation' },
  { id: 'acc-1500', code: '1500', name: 'Fixed Assets - Plant, Tools & Vehicles', account_type: 'ASSET', sub_type: 'Fixed Asset', is_system: 1, description: 'Capitalized tools, site vehicles, office equipment' },
  { id: 'acc-1590', code: '1590', name: 'Accumulated Depreciation', account_type: 'ASSET', sub_type: 'Contra Asset', is_system: 1, description: 'Cumulative depreciation on capitalized fixed assets' },
  { id: 'acc-2010', code: '2010', name: 'Accounts Payable (Sundry Creditors)', account_type: 'LIABILITY', sub_type: 'Current Liability', is_system: 1, description: 'Vendor bills & supplier payables' },
  { id: 'acc-2050', code: '2050', name: 'Bank Overdraft & OD Facilities', account_type: 'LIABILITY', sub_type: 'Loans & Borrowings', is_system: 1, description: 'Bank overdraft, cash credit & working capital borrowing facilities' },
  { id: 'acc-2100', code: '2100', name: 'Output GST Payable', account_type: 'LIABILITY', sub_type: 'Tax Liability', is_system: 1, description: 'CGST/SGST/IGST collected on sales invoices' },
  { id: 'acc-2150', code: '2150', name: 'TDS Payable', account_type: 'LIABILITY', sub_type: 'Tax Liability', is_system: 1, description: 'Tax deducted at source pending government challan deposit' },
  { id: 'acc-2200', code: '2200', name: 'Payroll & Salary Payable', account_type: 'LIABILITY', sub_type: 'Current Liability', is_system: 1, description: 'Accrued monthly employee salaries & reimbursements' },
  { id: 'acc-2300', code: '2300', name: 'Customer Advance & Booking Deposits', account_type: 'LIABILITY', sub_type: 'Current Liability', is_system: 1, description: 'Unbilled milestone advances received from customers' },
  { id: 'acc-2400', code: '2400', name: 'Suspense Account', account_type: 'LIABILITY', sub_type: 'Current Liability', is_system: 1, description: 'Unidentified incoming receipts held under liabilities pending verification and bank allocation' },
  { id: 'acc-3010', code: '3010', name: 'Share Capital / Owner Equity', account_type: 'EQUITY', sub_type: 'Capital', is_system: 1, description: 'Paid-up share capital and owner equity' },
  { id: 'acc-3020', code: '3020', name: 'Retained Earnings & Reserves', account_type: 'EQUITY', sub_type: 'Reserves', is_system: 1, description: 'Accumulated prior-period earnings' },
  { id: 'acc-4010', code: '4010', name: 'Solar EPC Installation Revenue', account_type: 'REVENUE', sub_type: 'Operating Revenue', is_system: 1, description: 'Revenue from rooftop & ground-mount EPC contracts' },
  { id: 'acc-4020', code: '4020', name: 'AMC & Service Maintenance Revenue', account_type: 'REVENUE', sub_type: 'Operating Revenue', is_system: 1, description: 'Annual maintenance contracts & paid service visits' },
  { id: 'acc-4030', code: '4030', name: 'Vendor Sales & Equipment Trading Revenue', account_type: 'REVENUE', sub_type: 'Operating Revenue', is_system: 1, description: 'B2B solar equipment sales to vendors/partners' },
  { id: 'acc-4090', code: '4090', name: 'Other Income / Asset Disposal Gain-Loss', account_type: 'REVENUE', sub_type: 'Other Income', is_system: 1, description: 'Miscellaneous income and fixed asset disposal variance' },
  { id: 'acc-5010', code: '5010', name: 'Cost of Solar Equipment & Materials (COGS)', account_type: 'EXPENSE', sub_type: 'Direct Cost', is_system: 1, description: 'PV panels, inverters, structures, cables & BOS procurement' },
  { id: 'acc-5020', code: '5020', name: 'Site Execution & Subcontractor Costs', account_type: 'EXPENSE', sub_type: 'Direct Cost', is_system: 1, description: 'Civil, mounting, electrical labor & net-metering permits' },
  { id: 'acc-5030', code: '5030', name: 'Salaries, Wages & Payroll Expense', account_type: 'EXPENSE', sub_type: 'Operating Expense', is_system: 1, description: 'Employee monthly salaries, overtime & incentives' },
  { id: 'acc-5040', code: '5040', name: 'Travel, Fuel & Field Operations Expense', account_type: 'EXPENSE', sub_type: 'Operating Expense', is_system: 1, description: 'Site travel, logistics, fuel & employee reimbursements' },
  { id: 'acc-5050', code: '5050', name: 'Office Rent, Utilities & Admin Overheads', account_type: 'EXPENSE', sub_type: 'Operating Expense', is_system: 1, description: 'Rent, electricity, software, marketing & general overheads' },
  { id: 'acc-5060', code: '5060', name: 'Depreciation & Amortization Expense', account_type: 'EXPENSE', sub_type: 'Non-Cash Expense', is_system: 1, description: 'SLM/WDV periodic fixed asset depreciation' },
  { id: 'acc-5090', code: '5090', name: 'Bank Charges & Loss on Asset Disposal', account_type: 'EXPENSE', sub_type: 'Other Expense', is_system: 1, description: 'Bank transaction fees & write-off losses' }
];

export type FinanceMasterOptionGroup = 'ACCOUNT_TYPE' | 'REGISTER_TYPE' | 'ENTRY_TYPE' | 'ASSET_CATEGORY';

const VALID_MASTER_GROUPS: FinanceMasterOptionGroup[] = [
  'ACCOUNT_TYPE',
  'REGISTER_TYPE',
  'ENTRY_TYPE',
  'ASSET_CATEGORY'
];

const DEFAULT_MASTER_OPTIONS: Array<{
  id: string;
  option_group: FinanceMasterOptionGroup;
  code: string;
  label: string;
  metadata: Record<string, any>;
}> = [
  { id: 'mo-acc-asset', option_group: 'ACCOUNT_TYPE', code: 'ASSET', label: 'Asset', metadata: { baseGroup: 'ASSET', normalBalance: 'DEBIT' } },
  { id: 'mo-acc-liability', option_group: 'ACCOUNT_TYPE', code: 'LIABILITY', label: 'Liability', metadata: { baseGroup: 'LIABILITY', normalBalance: 'CREDIT' } },
  { id: 'mo-acc-equity', option_group: 'ACCOUNT_TYPE', code: 'EQUITY', label: 'Equity', metadata: { baseGroup: 'EQUITY', normalBalance: 'CREDIT' } },
  { id: 'mo-acc-revenue', option_group: 'ACCOUNT_TYPE', code: 'REVENUE', label: 'Revenue', metadata: { baseGroup: 'REVENUE', normalBalance: 'CREDIT' } },
  { id: 'mo-acc-expense', option_group: 'ACCOUNT_TYPE', code: 'EXPENSE', label: 'Expense', metadata: { baseGroup: 'EXPENSE', normalBalance: 'DEBIT' } },

  { id: 'mo-reg-bank', option_group: 'REGISTER_TYPE', code: 'BANK', label: 'Bank Account', metadata: { baseBehavior: 'BANK', accountGroup: 'ASSET' } },
  { id: 'mo-reg-cash', option_group: 'REGISTER_TYPE', code: 'CASH', label: 'Cash Register', metadata: { baseBehavior: 'CASH', accountGroup: 'ASSET' } },
  { id: 'mo-reg-overdraft', option_group: 'REGISTER_TYPE', code: 'OVERDRAFT', label: 'Overdraft / OD Account', metadata: { baseBehavior: 'OVERDRAFT', accountGroup: 'LIABILITY', coaSubType: 'Loans & Borrowings' } },

  { id: 'mo-ent-direct', option_group: 'ENTRY_TYPE', code: 'DIRECT_EXPENSE', label: 'Direct Expense', metadata: { requiresEmployee: false, requireApproval: false } },
  { id: 'mo-ent-reimb', option_group: 'ENTRY_TYPE', code: 'REIMBURSEMENT', label: 'Employee Reimbursement', metadata: { requiresEmployee: true, requireApproval: true } },

  { id: 'mo-ast-tools', option_group: 'ASSET_CATEGORY', code: 'TOOLS_TESTING_EQUIPMENT', label: 'Tools & Testing Equipment', metadata: {} },
  { id: 'mo-ast-vehicles', option_group: 'ASSET_CATEGORY', code: 'VEHICLES_LOGISTICS', label: 'Vehicles & Logistics', metadata: {} },
  { id: 'mo-ast-it', option_group: 'ASSET_CATEGORY', code: 'IT_COMPUTERS', label: 'IT & Computers', metadata: {} },
  { id: 'mo-ast-machinery', option_group: 'ASSET_CATEGORY', code: 'MACHINERY_PLANT', label: 'Machinery & Plant', metadata: {} },
  { id: 'mo-ast-furniture', option_group: 'ASSET_CATEGORY', code: 'OFFICE_FURNITURE_FIXTURES', label: 'Office Furniture & Fixtures', metadata: {} }
];

const OVERDRAFT_EXPLICIT_CODES = new Set([
  'OVERDRAFT',
  'OD',
  'OD_ACCOUNT',
  'BANK_OD',
  'BANK_OVERDRAFT',
  'OVERDRAFT_ACCOUNT',
  'CC_OD',
  'OD_FACILITY'
]);

const isOverdraftTextPattern = (value: any): boolean => {
  const s = String(value || '').trim();
  if (!s) return false;
  return /\b(overdraft|od\s*a\/c|od\s*account|od\s*facility|bank\s*od|cc\s*\/?\s*od|od)\b/i.test(s);
};

const isOverdraftCodePattern = (code: any, label?: any, metadata?: any): boolean => {
  const normCode = String(code || '').trim().toUpperCase();
  if (OVERDRAFT_EXPLICIT_CODES.has(normCode)) return true;
  if (metadata && String(metadata.baseBehavior || '').trim().toUpperCase() === 'OVERDRAFT') return true;
  if (metadata && String(metadata.accountGroup || '').trim().toUpperCase() === 'LIABILITY') return true;
  if (normCode.includes('OVERDRAFT')) return true;
  if (label && isOverdraftTextPattern(label)) return true;
  return false;
};

const createHttpError = (message: string, statusCode = 400): Error => {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
};

class AccountingService {
  private schemaReady = false;
  private schemaPromise: Promise<void> | null = null;

  private async ensureTableColumns(
    pool: mysql.Pool,
    table: string,
    columnDefs: Array<[string, string]>
  ): Promise<void> {
    if (!columnDefs.length) return;
    try {
      const [cols]: any = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
      const existing = new Set(
        Array.isArray(cols)
          ? cols.map((c: any) => String(c?.Field || '').toLowerCase())
          : []
      );
      for (const [column, definition] of columnDefs) {
        if (!existing.has(column.toLowerCase())) {
          try {
            await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
            existing.add(column.toLowerCase());
          } catch (err: any) {
            console.warn(`[Accounting Schema] Notice adding ${table}.${column}:`, err?.message || err);
          }
        }
      }
    } catch (err: any) {
      console.warn(`[Accounting Schema] Notice inspecting ${table}:`, err?.message || err);
    }
  }

  private async ensureColumnType(
    pool: mysql.Pool,
    table: string,
    column: string,
    expectedTypeMarker: string,
    definition: string
  ): Promise<void> {
    try {
      const [cols]: any = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
      const matchCol = Array.isArray(cols)
        ? cols.find((c: any) => String(c?.Field || '').toLowerCase() === column.toLowerCase())
        : null;
      const currentType = String(matchCol?.Type || '').toLowerCase();
      if (currentType && !currentType.includes(expectedTypeMarker.toLowerCase())) {
        await pool.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${definition}`);
      }
    } catch {
      // Ignore non-fatal schema check notice
    }
  }

  private async getTableColumnsTx(conn: mysql.PoolConnection, table: string): Promise<Set<string> | null> {
    try {
      const [cols]: any = await conn.query(`SHOW COLUMNS FROM \`${table}\``);
      return new Set((cols || []).map((c: any) => String(c?.Field || '').toLowerCase()));
    } catch {
      return null;
    }
  }

  public async ensureAccountingSchema(pool: mysql.Pool, force = false): Promise<void> {
    if (this.schemaReady && !force) return;
    if (this.schemaPromise && !force) {
      return this.schemaPromise;
    }
    this.schemaPromise = this.runEnsureAccountingSchema(pool).finally(() => {
      this.schemaPromise = null;
    });
    return this.schemaPromise;
  }

  private async runEnsureAccountingSchema(pool: mysql.Pool): Promise<void> {

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_accounts\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`code\` VARCHAR(32) NOT NULL UNIQUE,
        \`name\` VARCHAR(255) NOT NULL,
        \`account_type\` VARCHAR(32) NOT NULL,
        \`sub_type\` VARCHAR(64) DEFAULT '',
        \`parent_id\` VARCHAR(64) DEFAULT NULL,
        \`description\` TEXT,
        \`opening_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`current_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`is_system\` TINYINT(1) NOT NULL DEFAULT 0,
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_acc_type\` (\`account_type\`),
        INDEX \`idx_acc_active\` (\`is_active\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_journal_entries\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`entry_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`entry_date\` DATE NOT NULL,
        \`reference_type\` VARCHAR(64) DEFAULT '',
        \`reference_id\` VARCHAR(64) DEFAULT '',
        \`reference_number\` VARCHAR(64) DEFAULT '',
        \`narration\` TEXT NOT NULL,
        \`total_debit\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_credit\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
        \`reversed_entry_id\` VARCHAR(64) DEFAULT NULL,
        \`posted_by\` VARCHAR(255) DEFAULT '',
        \`posted_at\` VARCHAR(64) DEFAULT NULL,
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_je_date\` (\`entry_date\`),
        INDEX \`idx_je_status\` (\`status\`),
        INDEX \`idx_je_ref\` (\`reference_type\`, \`reference_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_journal_lines\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`journal_id\` VARCHAR(64) NOT NULL,
        \`line_order\` INT NOT NULL DEFAULT 0,
        \`account_id\` VARCHAR(64) NOT NULL,
        \`account_code\` VARCHAR(32) DEFAULT '',
        \`account_name\` VARCHAR(255) DEFAULT '',
        \`description\` VARCHAR(500) DEFAULT '',
        \`project_id\` VARCHAR(64) DEFAULT '',
        \`project_title\` VARCHAR(255) DEFAULT '',
        \`party_type\` VARCHAR(32) DEFAULT 'NONE',
        \`party_id\` VARCHAR(64) DEFAULT '',
        \`party_name\` VARCHAR(255) DEFAULT '',
        \`bank_account_id\` VARCHAR(64) DEFAULT '',
        \`debit\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`credit\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX \`idx_jl_journal\` (\`journal_id\`),
        INDEX \`idx_jl_account\` (\`account_id\`),
        INDEX \`idx_jl_project\` (\`project_id\`),
        INDEX \`idx_jl_bank\` (\`bank_account_id\`),
        CONSTRAINT \`fk_jl_journal\` FOREIGN KEY (\`journal_id\`) REFERENCES \`solar_acc_journal_entries\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_bank_accounts\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`account_name\` VARCHAR(255) NOT NULL,
        \`account_type\` VARCHAR(16) NOT NULL DEFAULT 'BANK',
        \`bank_name\` VARCHAR(255) DEFAULT '',
        \`account_number\` VARCHAR(64) DEFAULT '',
        \`ifsc_code\` VARCHAR(32) DEFAULT '',
        \`branch\` VARCHAR(255) DEFAULT '',
        \`coa_account_id\` VARCHAR(64) DEFAULT '',
        \`opening_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`current_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`is_primary\` TINYINT(1) NOT NULL DEFAULT 0,
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_bank_transfers\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`transfer_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`transfer_date\` DATE NOT NULL,
        \`from_account_id\` VARCHAR(64) NOT NULL,
        \`to_account_id\` VARCHAR(64) NOT NULL,
        \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`mode\` VARCHAR(64) DEFAULT 'Bank Transfer',
        \`reference_no\` VARCHAR(128) DEFAULT '',
        \`notes\` TEXT,
        \`journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_bt_date\` (\`transfer_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_bank_reconciliations\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`bank_account_id\` VARCHAR(64) NOT NULL,
        \`statement_date\` DATE NOT NULL,
        \`book_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`statement_balance\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`cleared_txn_ids_json\` LONGTEXT,
        \`difference\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
        \`notes\` TEXT,
        \`reconciled_by\` VARCHAR(255) DEFAULT '',
        \`reconciled_at\` VARCHAR(64) DEFAULT NULL,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_br_bank\` (\`bank_account_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_vendor_bills\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`bill_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`vendor_id\` VARCHAR(64) NOT NULL,
        \`vendor_name\` VARCHAR(255) NOT NULL,
        \`vendor_gst\` VARCHAR(64) DEFAULT '',
        \`po_id\` VARCHAR(64) DEFAULT '',
        \`po_number\` VARCHAR(64) DEFAULT '',
        \`project_id\` VARCHAR(64) DEFAULT '',
        \`project_title\` VARCHAR(255) DEFAULT '',
        \`bill_date\` DATE NOT NULL,
        \`due_date\` DATE DEFAULT NULL,
        \`category\` VARCHAR(128) DEFAULT 'Material Purchase',
        \`subtotal\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`gst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tds_section\` VARCHAR(32) DEFAULT '',
        \`tds_rate\` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        \`tds_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`paid_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`returned_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`refunded_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`balance_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`itc_eligible\` TINYINT(1) NOT NULL DEFAULT 1,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'OPEN',
        \`expense_account_id\` VARCHAR(64) DEFAULT '',
        \`journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`notes\` TEXT,
        \`items_json\` LONGTEXT,
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_vb_vendor\` (\`vendor_id\`),
        INDEX \`idx_vb_status\` (\`status\`),
        INDEX \`idx_vb_due\` (\`due_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_vendor_payments\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`payment_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`bill_id\` VARCHAR(64) NOT NULL,
        \`vendor_id\` VARCHAR(64) NOT NULL,
        \`vendor_name\` VARCHAR(255) NOT NULL,
        \`payment_date\` DATE NOT NULL,
        \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tds_deducted\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`net_paid\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`bank_account_id\` VARCHAR(64) DEFAULT '',
        \`payment_mode\` VARCHAR(64) DEFAULT 'Bank NEFT/RTGS',
        \`reference_no\` VARCHAR(128) DEFAULT '',
        \`notes\` TEXT,
        \`journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`recorded_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_vp_bill\` (\`bill_id\`),
        INDEX \`idx_vp_vendor\` (\`vendor_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_tds_entries\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`section\` VARCHAR(32) NOT NULL,
        \`party_type\` VARCHAR(32) DEFAULT 'VENDOR',
        \`party_id\` VARCHAR(64) DEFAULT '',
        \`party_name\` VARCHAR(255) NOT NULL,
        \`pan_number\` VARCHAR(32) DEFAULT '',
        \`source_type\` VARCHAR(32) NOT NULL,
        \`source_id\` VARCHAR(64) NOT NULL,
        \`source_number\` VARCHAR(64) DEFAULT '',
        \`deduction_date\` DATE NOT NULL,
        \`gross_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tds_rate\` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        \`tds_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'DEDUCTED',
        \`challan_no\` VARCHAR(64) DEFAULT '',
        \`bsr_code\` VARCHAR(32) DEFAULT '',
        \`deposit_date\` DATE DEFAULT NULL,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_tds_status\` (\`status\`),
        INDEX \`idx_tds_date\` (\`deduction_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_budgets\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`name\` VARCHAR(255) NOT NULL,
        \`fiscal_year\` VARCHAR(32) NOT NULL,
        \`period_type\` VARCHAR(32) NOT NULL DEFAULT 'ANNUAL',
        \`period_label\` VARCHAR(64) NOT NULL,
        \`department\` VARCHAR(128) DEFAULT '',
        \`category\` VARCHAR(128) DEFAULT '',
        \`project_id\` VARCHAR(64) DEFAULT '',
        \`project_title\` VARCHAR(255) DEFAULT '',
        \`account_id\` VARCHAR(64) DEFAULT '',
        \`allocated_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`notes\` TEXT,
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_budget_fy\` (\`fiscal_year\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_fixed_assets\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`asset_code\` VARCHAR(64) NOT NULL UNIQUE,
        \`name\` VARCHAR(255) NOT NULL,
        \`category\` VARCHAR(128) NOT NULL,
        \`purchase_date\` DATE NOT NULL,
        \`vendor_name\` VARCHAR(255) DEFAULT '',
        \`purchase_cost\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`salvage_value\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`useful_life_years\` INT NOT NULL DEFAULT 5,
        \`depreciation_method\` VARCHAR(16) NOT NULL DEFAULT 'SLM',
        \`depreciation_rate\` DECIMAL(6,2) NOT NULL DEFAULT 20.00,
        \`accumulated_depreciation\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`book_value\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`last_depreciation_date\` DATE DEFAULT NULL,
        \`asset_account_id\` VARCHAR(64) DEFAULT '',
        \`dep_expense_account_id\` VARCHAR(64) DEFAULT '',
        \`location\` VARCHAR(255) DEFAULT '',
        \`custodian\` VARCHAR(255) DEFAULT '',
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
        \`disposal_date\` DATE DEFAULT NULL,
        \`disposal_proceeds\` DECIMAL(14,2) DEFAULT 0.00,
        \`disposal_gain_loss\` DECIMAL(14,2) DEFAULT 0.00,
        \`disposal_journal_id\` VARCHAR(64) DEFAULT NULL,
        \`purchase_journal_id\` VARCHAR(64) DEFAULT NULL,
        \`notes\` TEXT,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_fa_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_asset_depreciation\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`asset_id\` VARCHAR(64) NOT NULL,
        \`period_label\` VARCHAR(64) NOT NULL,
        \`run_date\` DATE NOT NULL,
        \`opening_book_value\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`depreciation_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`closing_book_value\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`run_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_ad_asset\` (\`asset_id\`),
        CONSTRAINT \`fk_ad_asset\` FOREIGN KEY (\`asset_id\`) REFERENCES \`solar_acc_fixed_assets\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_settings\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`fiscal_year_start_month\` INT NOT NULL DEFAULT 4,
        \`active_fiscal_year\` VARCHAR(32) NOT NULL DEFAULT '2026-27',
        \`lock_date\` DATE DEFAULT NULL,
        \`currency\` VARCHAR(16) NOT NULL DEFAULT 'INR',
        \`approval_threshold\` DECIMAL(14,2) NOT NULL DEFAULT 10000.00,
        \`require_expense_approval\` TINYINT(1) NOT NULL DEFAULT 1,
        \`auto_post_erp_vouchers\` TINYINT(1) NOT NULL DEFAULT 1,
        \`journal_prefix\` VARCHAR(16) NOT NULL DEFAULT 'JV-',
        \`bill_prefix\` VARCHAR(16) NOT NULL DEFAULT 'BILL-',
        \`voucher_prefix\` VARCHAR(16) NOT NULL DEFAULT 'VOU-',
        \`default_cash_account_id\` VARCHAR(64) DEFAULT 'acc-1010',
        \`default_bank_account_id\` VARCHAR(64) DEFAULT 'acc-1020',
        \`default_ar_account_id\` VARCHAR(64) DEFAULT 'acc-1100',
        \`default_ap_account_id\` VARCHAR(64) DEFAULT 'acc-2010',
        \`default_sales_account_id\` VARCHAR(64) DEFAULT 'acc-4010',
        \`default_cogs_account_id\` VARCHAR(64) DEFAULT 'acc-5010',
        \`default_output_gst_account_id\` VARCHAR(64) DEFAULT 'acc-2100',
        \`default_input_gst_account_id\` VARCHAR(64) DEFAULT 'acc-1150',
        \`default_tds_account_id\` VARCHAR(64) DEFAULT 'acc-2150',
        \`default_payroll_account_id\` VARCHAR(64) DEFAULT 'acc-5030',
        \`default_dep_expense_account_id\` VARCHAR(64) DEFAULT 'acc-5060',
        \`default_disposal_gain_loss_account_id\` VARCHAR(64) DEFAULT 'acc-4090',
        \`updated_by\` VARCHAR(255) DEFAULT '',
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_audit_logs\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`actor_id\` VARCHAR(64) NOT NULL,
        \`actor_name\` VARCHAR(255) NOT NULL,
        \`actor_role\` VARCHAR(64) NOT NULL,
        \`module\` VARCHAR(64) NOT NULL,
        \`action\` VARCHAR(64) NOT NULL,
        \`entity_id\` VARCHAR(64) DEFAULT '',
        \`entity_ref\` VARCHAR(128) DEFAULT '',
        \`summary\` TEXT NOT NULL,
        \`details_json\` LONGTEXT,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_acc_audit_module\` (\`module\`),
        INDEX \`idx_acc_audit_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Safe batched column extensions on existing ERP tables (1 SHOW COLUMNS per table)
    await Promise.all([
      this.ensureTableColumns(pool, 'solar_payments', [
        ['invoice_id', "VARCHAR(64) DEFAULT ''"],
        ['invoice_number', "VARCHAR(64) DEFAULT ''"],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"],
        ['journal_entry_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_expenses', [
        ['expense_type', "VARCHAR(64) DEFAULT 'DIRECT_EXPENSE'"],
        ['is_employee_claim', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['status', "VARCHAR(32) DEFAULT 'PAID'"],
        ['employee_id', "VARCHAR(64) DEFAULT ''"],
        ['employee_name', "VARCHAR(255) DEFAULT ''"],
        ['payroll_month', "VARCHAR(16) DEFAULT ''"],
        ['description', 'TEXT'],
        ['attachments_json', 'LONGTEXT DEFAULT NULL'],
        ['vendor_id', "VARCHAR(64) DEFAULT ''"],
        ['creditor_id', "VARCHAR(64) DEFAULT ''"],
        ['creditor_name', "VARCHAR(255) DEFAULT ''"],
        ['tds_percentage', 'DECIMAL(6,2) NOT NULL DEFAULT 0.00'],
        ['tds_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['net_payable', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['gst_amount', 'DECIMAL(14,2) DEFAULT 0.00'],
        ['itc_eligible', 'TINYINT(1) DEFAULT 0'],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"],
        ['expense_account_id', "VARCHAR(64) DEFAULT ''"],
        ['journal_entry_id', "VARCHAR(64) DEFAULT ''"],
        ['approval_journal_entry_id', "VARCHAR(64) DEFAULT ''"],
        ['submitted_by', "VARCHAR(255) DEFAULT ''"],
        ['submitted_at', 'VARCHAR(64) DEFAULT NULL'],
        ['reviewed_by', "VARCHAR(255) DEFAULT ''"],
        ['reviewed_at', 'VARCHAR(64) DEFAULT NULL'],
        ['approved_at', 'VARCHAR(64) DEFAULT NULL'],
        ['rejection_reason', 'TEXT'],
        ['approval_history_json', 'LONGTEXT DEFAULT NULL'],
        ['settlement_method', "VARCHAR(32) DEFAULT 'NONE'"],
        ['payslip_id', "VARCHAR(64) DEFAULT ''"],
        ['payslip_number', "VARCHAR(64) DEFAULT ''"],
        ['reimbursed_in_payroll_at', 'VARCHAR(64) DEFAULT NULL'],
        ['paid_at', 'VARCHAR(64) DEFAULT NULL'],
        ['paid_by', "VARCHAR(255) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_payslips', [
        ['allowances_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['tds_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['expense_reimbursements_json', 'LONGTEXT DEFAULT NULL'],
        ['expense_reimbursement_total', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"],
        ['journal_entry_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      pool.query(`
        CREATE TABLE IF NOT EXISTS \`solar_expense_attachments\` (
          \`id\` VARCHAR(64) PRIMARY KEY,
          \`expense_id\` VARCHAR(64) NOT NULL,
          \`file_name\` VARCHAR(255) NOT NULL,
          \`file_url\` TEXT NOT NULL,
          \`file_path\` VARCHAR(512) NOT NULL,
          \`mime_type\` VARCHAR(128) NOT NULL,
          \`file_size\` BIGINT NOT NULL DEFAULT 0,
          \`uploaded_by\` VARCHAR(255) DEFAULT '',
          \`uploaded_at\` VARCHAR(64) DEFAULT NULL,
          INDEX \`idx_exp_att_expense\` (\`expense_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `),
      this.ensureTableColumns(pool, 'solar_sales_invoices', [
        ['cgst_amount', 'DECIMAL(14,2) DEFAULT 0.00'],
        ['sgst_amount', 'DECIMAL(14,2) DEFAULT 0.00'],
        ['igst_amount', 'DECIMAL(14,2) DEFAULT 0.00'],
        ['einvoice_irn', "VARCHAR(128) DEFAULT ''"],
        ['einvoice_ack_no', "VARCHAR(64) DEFAULT ''"],
        ['einvoice_ack_date', "VARCHAR(64) DEFAULT ''"],
        ['einvoice_status', "VARCHAR(32) DEFAULT 'NOT_GENERATED'"],
        ['returned_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['refunded_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_vendor_sales_invoices', [
        ['returned_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['refunded_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_vendor_sales_payments', [
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"],
        ['journal_entry_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_purchase_orders', [
        ['paid_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['returned_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['refunded_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['balance_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['bank_account_id', "VARCHAR(64) DEFAULT ''"]
      ]),
      this.ensureTableColumns(pool, 'solar_acc_vendor_bills', [
        ['returned_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['refunded_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00']
      ]),
      this.ensureTableColumns(pool, 'solar_acc_fixed_assets', [
        ['payment_bank_account_id', "VARCHAR(64) DEFAULT ''"]
      ])
    ]);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_sales_returns\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`return_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`return_date\` DATE NOT NULL,
        \`target_type\` VARCHAR(32) NOT NULL DEFAULT 'CUSTOMER_INVOICE',
        \`return_mode\` VARCHAR(32) NOT NULL DEFAULT 'PRODUCT_ONLY',
        \`reason_category\` VARCHAR(64) DEFAULT 'OTHER',
        \`invoice_id\` VARCHAR(64) NOT NULL,
        \`invoice_number\` VARCHAR(64) DEFAULT '',
        \`party_id\` VARCHAR(64) DEFAULT '',
        \`party_name\` VARCHAR(255) NOT NULL,
        \`project_id\` VARCHAR(64) DEFAULT '',
        \`project_title\` VARCHAR(255) DEFAULT '',
        \`reason\` VARCHAR(500) DEFAULT '',
        \`notes\` TEXT,
        \`warehouse_id\` VARCHAR(64) DEFAULT '',
        \`warehouse_name\` VARCHAR(255) DEFAULT '',
        \`restock_inventory\` TINYINT(1) NOT NULL DEFAULT 1,
        \`product_subtotal\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`product_tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`product_total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_subtotal\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`adjustment_total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`subtotal\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`settlement_mode\` VARCHAR(32) NOT NULL DEFAULT 'CREDIT_NOTE',
        \`refund_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`bank_account_id\` VARCHAR(64) DEFAULT '',
        \`bank_account_name\` VARCHAR(255) DEFAULT '',
        \`credit_journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`refund_journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'POSTED',
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_sr_invoice\` (\`target_type\`, \`invoice_id\`),
        INDEX \`idx_sr_date\` (\`return_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_sales_return_items\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`return_id\` VARCHAR(64) NOT NULL,
        \`line_order\` INT NOT NULL DEFAULT 0,
        \`product_id\` VARCHAR(64) DEFAULT NULL,
        \`package_id\` VARCHAR(64) DEFAULT NULL,
        \`is_package\` TINYINT(1) NOT NULL DEFAULT 0,
        \`description\` VARCHAR(500) NOT NULL,
        \`hsn_code\` VARCHAR(32) DEFAULT '',
        \`unit\` VARCHAR(32) NOT NULL DEFAULT 'Nos',
        \`original_quantity\` DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
        \`quantity\` DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
        \`base_quantity\` DECIMAL(14,4) DEFAULT NULL,
        \`base_unit\` VARCHAR(32) DEFAULT '',
        \`conversion_factor\` DECIMAL(14,6) NOT NULL DEFAULT 1.000000,
        \`package_components_json\` LONGTEXT DEFAULT NULL,
        \`rate\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`taxable_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`gst_rate\` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        \`cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX \`idx_sri_return\` (\`return_id\`),
        CONSTRAINT \`fk_sri_return\` FOREIGN KEY (\`return_id\`) REFERENCES \`solar_sales_returns\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await Promise.all([
      this.ensureTableColumns(pool, 'solar_sales_returns', [
        ['return_mode', "VARCHAR(32) NOT NULL DEFAULT 'PRODUCT_ONLY'"],
        ['reason_category', "VARCHAR(64) DEFAULT 'OTHER'"],
        ['product_subtotal', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['product_tax_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['product_total_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_subtotal', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_cgst_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_sgst_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_igst_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_tax_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00'],
        ['adjustment_total_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00']
      ]),
      this.ensureTableColumns(pool, 'solar_sales_return_items', [
        ['package_id', 'VARCHAR(64) DEFAULT NULL'],
        ['is_package', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['base_quantity', 'DECIMAL(14,4) DEFAULT NULL'],
        ['base_unit', "VARCHAR(32) DEFAULT ''"],
        ['conversion_factor', 'DECIMAL(14,6) NOT NULL DEFAULT 1.000000'],
        ['package_components_json', 'LONGTEXT DEFAULT NULL']
      ])
    ]);

    for (const [tbl, col, marker, def] of [
      ['solar_sales_return_items', 'original_quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000'],
      ['solar_sales_return_items', 'quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000'],
      ['solar_purchase_return_items', 'original_quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000'],
      ['solar_purchase_return_items', 'quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000']
    ] as const) {
      await this.ensureColumnType(pool, tbl, col, marker, def);
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_purchase_returns\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`return_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`return_date\` DATE NOT NULL,
        \`purchase_order_id\` VARCHAR(64) NOT NULL,
        \`po_number\` VARCHAR(64) DEFAULT '',
        \`vendor_bill_id\` VARCHAR(64) DEFAULT '',
        \`vendor_id\` VARCHAR(64) DEFAULT '',
        \`vendor_name\` VARCHAR(255) NOT NULL,
        \`project_id\` VARCHAR(64) DEFAULT '',
        \`project_title\` VARCHAR(255) DEFAULT '',
        \`reason\` VARCHAR(500) DEFAULT '',
        \`notes\` TEXT,
        \`warehouse_id\` VARCHAR(64) DEFAULT '',
        \`warehouse_name\` VARCHAR(255) DEFAULT '',
        \`deduct_inventory\` TINYINT(1) NOT NULL DEFAULT 1,
        \`subtotal\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`settlement_mode\` VARCHAR(32) NOT NULL DEFAULT 'DEBIT_NOTE',
        \`refund_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`bank_account_id\` VARCHAR(64) DEFAULT '',
        \`bank_account_name\` VARCHAR(255) DEFAULT '',
        \`debit_journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`refund_journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'POSTED',
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_pr_po\` (\`purchase_order_id\`),
        INDEX \`idx_pr_date\` (\`return_date\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_purchase_return_items\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`return_id\` VARCHAR(64) NOT NULL,
        \`line_order\` INT NOT NULL DEFAULT 0,
        \`product_id\` VARCHAR(64) DEFAULT NULL,
        \`description\` VARCHAR(500) NOT NULL,
        \`hsn_code\` VARCHAR(32) DEFAULT '',
        \`unit\` VARCHAR(32) NOT NULL DEFAULT 'Nos',
        \`original_quantity\` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        \`quantity\` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        \`rate\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`taxable_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`gst_rate\` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        \`cgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`sgst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`igst_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`tax_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`total_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX \`idx_pri_return\` (\`return_id\`),
        CONSTRAINT \`fk_pri_return\` FOREIGN KEY (\`return_id\`) REFERENCES \`solar_purchase_returns\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Seed default Chart of Accounts if empty
    const [accCountRows]: any = await pool.query('SELECT COUNT(*) AS cnt FROM `solar_acc_accounts`');
    if (Number(accCountRows?.[0]?.cnt || 0) === 0) {
      for (const acc of DEFAULT_COA) {
        await pool.query(
          `INSERT IGNORE INTO \`solar_acc_accounts\` (\`id\`, \`code\`, \`name\`, \`account_type\`, \`sub_type\`, \`description\`, \`opening_balance\`, \`current_balance\`, \`is_system\`, \`is_active\`)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 1)`,
          [acc.id, acc.code, acc.name, acc.account_type, acc.sub_type, acc.description, acc.is_system]
        );
      }
    } else {
      // Idempotently seed mandatory system accounts on existing databases
      for (const sysId of ['acc-1090', 'acc-2050', 'acc-2400']) {
        const def = DEFAULT_COA.find(a => a.id === sysId);
        if (!def) continue;
        const [existsRows]: any = await pool.query(
          'SELECT `id` FROM `solar_acc_accounts` WHERE `id` = ? OR `code` = ? LIMIT 1',
          [def.id, def.code]
        );
        if (!existsRows?.length) {
          await pool.query(
            `INSERT IGNORE INTO \`solar_acc_accounts\` (\`id\`, \`code\`, \`name\`, \`account_type\`, \`sub_type\`, \`description\`, \`opening_balance\`, \`current_balance\`, \`is_system\`, \`is_active\`)
             VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 1)`,
            [def.id, def.code, def.name, def.account_type, def.sub_type, def.description, def.is_system]
          );
        }
      }
    }

    // Seed default Cash & Primary Bank accounts if empty (and guarantee a Cash account exists if none seeded yet)
    const [bankCountRows]: any = await pool.query('SELECT COUNT(*) AS cnt FROM `solar_acc_bank_accounts`');
    if (Number(bankCountRows?.[0]?.cnt || 0) === 0) {
      await pool.query(
        `INSERT IGNORE INTO \`solar_acc_bank_accounts\` (\`id\`, \`account_name\`, \`account_type\`, \`bank_name\`, \`account_number\`, \`ifsc_code\`, \`branch\`, \`coa_account_id\`, \`opening_balance\`, \`current_balance\`, \`is_primary\`, \`is_active\`)
         VALUES
         ('bank-cash-main', 'Office Petty Cash Register', 'CASH', 'Cash Drawer', 'CASH-01', '', 'Head Office', 'acc-1010', 0, 0, 0, 1),
         ('bank-main-current', 'Primary Corporate Current Account', 'BANK', 'Operating Bank', 'REJOY-CORP-001', '', 'Main Branch', 'acc-1020', 0, 0, 1, 1)`
      );
    } else {
      const [cashCheckRows]: any = await pool.query(
        "SELECT COUNT(*) AS cnt FROM `solar_acc_bank_accounts` WHERE UPPER(`account_type`) = 'CASH' OR `id` = 'bank-cash-main'"
      );
      if (Number(cashCheckRows?.[0]?.cnt || 0) === 0) {
        await pool.query(
          `INSERT IGNORE INTO \`solar_acc_bank_accounts\` (\`id\`, \`account_name\`, \`account_type\`, \`bank_name\`, \`account_number\`, \`ifsc_code\`, \`branch\`, \`coa_account_id\`, \`opening_balance\`, \`current_balance\`, \`is_primary\`, \`is_active\`)
           VALUES ('bank-cash-main', 'Office Petty Cash Register', 'CASH', 'Cash Drawer', 'CASH-01', '', 'Head Office', 'acc-1010', 0, 0, 0, 1)`
        );
      }
    }

    // Seed default accounting settings row
    await pool.query(
      `INSERT IGNORE INTO \`solar_acc_settings\` (\`id\`, \`fiscal_year_start_month\`, \`active_fiscal_year\`, \`currency\`, \`approval_threshold\`)
       VALUES ('default', 4, '2026-27', 'INR', 10000.00)`
    );

    // Master options registry (custom Account Types, Register Types, Expense Entry Types, Fixed Asset Categories)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_master_options\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`option_group\` VARCHAR(48) NOT NULL,
        \`code\` VARCHAR(64) NOT NULL,
        \`label\` VARCHAR(128) NOT NULL,
        \`metadata_json\` TEXT,
        \`is_system\` TINYINT(1) NOT NULL DEFAULT 0,
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY \`uq_master_group_code\` (\`option_group\`, \`code\`),
        INDEX \`idx_master_group_active\` (\`option_group\`, \`is_active\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Ensure target columns accommodate custom master option codes (64 chars) only if not already varchar(64+)
    await this.ensureColumnType(pool, 'solar_acc_accounts', 'account_type', 'varchar(64)', 'VARCHAR(64) NOT NULL');
    await this.ensureColumnType(pool, 'solar_acc_bank_accounts', 'account_type', 'varchar(64)', "VARCHAR(64) NOT NULL DEFAULT 'BANK'");
    await this.ensureColumnType(pool, 'solar_expenses', 'expense_type', 'varchar(64)', "VARCHAR(64) DEFAULT 'DIRECT_EXPENSE'");
    await this.ensureTableColumns(pool, 'solar_acc_journal_lines', [
      ['bank_account_id', "VARCHAR(64) DEFAULT ''"]
    ]);
    await pool.query('ALTER TABLE `solar_acc_journal_lines` ADD INDEX `idx_jl_bank` (`bank_account_id`)').catch(() => {});

    for (const def of DEFAULT_MASTER_OPTIONS) {
      await pool.query(
        `INSERT IGNORE INTO \`solar_acc_master_options\`
         (\`id\`, \`option_group\`, \`code\`, \`label\`, \`metadata_json\`, \`is_system\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, 1, 1, 'System')`,
        [def.id, def.option_group, def.code, def.label, JSON.stringify(def.metadata)]
      );
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_creditors\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`creditor_code\` VARCHAR(64) DEFAULT '',
        \`name\` VARCHAR(255) NOT NULL,
        \`company_name\` VARCHAR(255) DEFAULT '',
        \`creditor_type\` VARCHAR(64) DEFAULT 'Service Provider',
        \`contact_person\` VARCHAR(255) DEFAULT '',
        \`phone\` VARCHAR(64) DEFAULT '',
        \`email\` VARCHAR(255) DEFAULT '',
        \`pan_number\` VARCHAR(32) DEFAULT '',
        \`gst_number\` VARCHAR(32) DEFAULT '',
        \`address\` TEXT,
        \`notes\` TEXT,
        \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_creditor_name\` (\`name\`),
        INDEX \`idx_creditor_active\` (\`is_active\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_suspense_entries\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`suspense_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`transaction_date\` DATE NOT NULL,
        \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`transferred_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`remaining_amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`payment_reference\` VARCHAR(128) DEFAULT '',
        \`sender_info\` VARCHAR(255) DEFAULT '',
        \`party_type\` VARCHAR(32) DEFAULT 'UNKNOWN',
        \`party_id\` VARCHAR(64) DEFAULT '',
        \`party_name\` VARCHAR(255) DEFAULT '',
        \`remarks\` TEXT,
        \`suspense_account_id\` VARCHAR(64) DEFAULT 'acc-2400',
        \`clearing_account_id\` VARCHAR(64) DEFAULT 'acc-1090',
        \`receipt_journal_id\` VARCHAR(64) DEFAULT '',
        \`status\` VARCHAR(32) NOT NULL DEFAULT 'PENDING',
        \`created_by\` VARCHAR(255) DEFAULT '',
        \`resolved_at\` VARCHAR(64) DEFAULT NULL,
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX \`idx_susp_status\` (\`status\`),
        INDEX \`idx_susp_date\` (\`transaction_date\`),
        INDEX \`idx_susp_party\` (\`party_type\`, \`party_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`solar_acc_suspense_transfers\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`suspense_id\` VARCHAR(64) NOT NULL,
        \`transfer_number\` VARCHAR(64) NOT NULL UNIQUE,
        \`transfer_date\` DATE NOT NULL,
        \`amount\` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        \`bank_account_id\` VARCHAR(64) NOT NULL,
        \`bank_account_name\` VARCHAR(255) DEFAULT '',
        \`verified_party_type\` VARCHAR(32) DEFAULT 'OTHER',
        \`verified_party_id\` VARCHAR(64) DEFAULT '',
        \`verified_party_name\` VARCHAR(255) NOT NULL,
        \`settlement_account_id\` VARCHAR(64) NOT NULL DEFAULT 'acc-2300',
        \`transaction_reference\` VARCHAR(128) DEFAULT '',
        \`original_reference\` VARCHAR(128) DEFAULT '',
        \`remarks\` TEXT,
        \`journal_entry_id\` VARCHAR(64) DEFAULT '',
        \`verified_by\` VARCHAR(255) DEFAULT '',
        \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX \`idx_st_suspense\` (\`suspense_id\`),
        INDEX \`idx_st_bank\` (\`bank_account_id\`),
        INDEX \`idx_st_date\` (\`transfer_date\`),
        CONSTRAINT \`fk_st_suspense\` FOREIGN KEY (\`suspense_id\`) REFERENCES \`solar_acc_suspense_entries\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.ensureTableColumns(pool, 'solar_acc_settings', [
      ['default_suspense_account_id', "VARCHAR(64) DEFAULT 'acc-2400'"],
      ['default_suspense_clearing_account_id', "VARCHAR(64) DEFAULT 'acc-1090'"]
    ]);

    await pool.query(
      'UPDATE `solar_expenses` SET `net_payable` = ROUND(GREATEST(0, `amount` - COALESCE(`tds_amount`, 0)), 2) WHERE `net_payable` = 0 AND `amount` > 0 AND COALESCE(`tds_amount`, 0) = 0'
    ).catch(() => {});

    // Safe idempotent migration: reclassify any existing Overdraft / OD accounts from Assets -> Liabilities (Loans & Borrowings)
    await this.migrateOverdraftAccounts(pool).catch(err => {
      console.warn('[Accounting Migration] Overdraft reclassification notice:', err?.message || err);
    });

    this.schemaReady = true;
  }

  private mapMasterOptionRow(r: any): any {
    let metadata: Record<string, any> = {};
    try {
      if (r.metadata_json) metadata = JSON.parse(r.metadata_json);
    } catch {}
    return {
      id: r.id,
      optionGroup: r.option_group,
      code: r.code,
      label: r.label,
      metadata,
      isSystem: Boolean(r.is_system),
      isActive: r.is_active !== 0,
      createdBy: r.created_by || '',
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }

  public async getMasterOptions(pool: mysql.Pool, optionGroup?: string): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const cleanGroup = String(optionGroup || '').trim().toUpperCase();
    if (cleanGroup && !VALID_MASTER_GROUPS.includes(cleanGroup as FinanceMasterOptionGroup)) {
      throw createHttpError('Invalid finance master option group.', 400);
    }
    const [rows]: any = cleanGroup
      ? await pool.query(
          'SELECT * FROM `solar_acc_master_options` WHERE `option_group` = ? AND `is_active` = 1 ORDER BY `is_system` DESC, `label` ASC',
          [cleanGroup]
        )
      : await pool.query(
          'SELECT * FROM `solar_acc_master_options` WHERE `is_active` = 1 ORDER BY `option_group` ASC, `is_system` DESC, `label` ASC'
        );
    return (rows || []).map((r: any) => this.mapMasterOptionRow(r));
  }

  public async createMasterOption(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const optionGroup = String(data?.optionGroup || '').trim().toUpperCase() as FinanceMasterOptionGroup;
    if (!VALID_MASTER_GROUPS.includes(optionGroup)) {
      throw createHttpError('Invalid master option group requested.', 400);
    }

    const label = String(data?.label || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length < 2) {
      throw createHttpError('Name / Label is required (at least 2 characters).', 400);
    }
    if (label.length > 100) {
      throw createHttpError('Name / Label must be 100 characters or fewer.', 400);
    }

    if (String(data?.code || '').trim().toUpperCase() === '__CREATE_NEW__') {
      throw createHttpError('Reserved code cannot be used.', 400);
    }

    const rawCodeInput = String(data?.code || label)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);

    if (!rawCodeInput || !/^[A-Z0-9][A-Z0-9_]*$/.test(rawCodeInput)) {
      throw createHttpError('Code must contain alphanumeric characters.', 400);
    }
    if (rawCodeInput === '__CREATE_NEW__') {
      throw createHttpError('Reserved code cannot be used.', 400);
    }

    const [existingRows]: any = await pool.query(
      'SELECT `id`, `code`, `label` FROM `solar_acc_master_options` WHERE `option_group` = ?',
      [optionGroup]
    );
    const lowerLabel = label.toLowerCase();
    for (const ex of existingRows || []) {
      if (String(ex.code || '').toUpperCase() === rawCodeInput) {
        throw createHttpError(`Code "${rawCodeInput}" already exists in this list.`, 409);
      }
      if (String(ex.label || '').trim().toLowerCase() === lowerLabel) {
        throw createHttpError(`"${label}" already exists in this list.`, 409);
      }
    }

    // Also block duplicates against existing Fixed Asset category strings if creating ASSET_CATEGORY
    if (optionGroup === 'ASSET_CATEGORY') {
      const [assetCatRows]: any = await pool.query(
        'SELECT DISTINCT `category` FROM `solar_acc_fixed_assets` WHERE LOWER(TRIM(`category`)) = ? LIMIT 1',
        [lowerLabel]
      );
      if (assetCatRows?.length > 0) {
        throw createHttpError(`Asset category "${label}" already exists.`, 409);
      }
    }

    const rawMeta = data?.metadata && typeof data.metadata === 'object' ? data.metadata : {};
    let metadata: Record<string, any> = {};

    if (optionGroup === 'ACCOUNT_TYPE') {
      const baseGroup = String(rawMeta.baseGroup || 'EXPENSE').trim().toUpperCase();
      if (!['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(baseGroup)) {
        throw createHttpError('Account classification group must be ASSET, LIABILITY, EQUITY, REVENUE, or EXPENSE.', 400);
      }
      if ((isOverdraftCodePattern(rawCodeInput, label, rawMeta)) && baseGroup !== 'LIABILITY') {
        throw createHttpError('Overdraft / OD account types must be classified under LIABILITY (Credit normal balance), never under ASSET.', 400);
      }
      const defaultNormal = (baseGroup === 'ASSET' || baseGroup === 'EXPENSE') ? 'DEBIT' : 'CREDIT';
      const normalBalance = rawMeta.normalBalance === 'DEBIT' || rawMeta.normalBalance === 'CREDIT'
        ? rawMeta.normalBalance
        : defaultNormal;
      if (isOverdraftCodePattern(rawCodeInput, label, rawMeta) && normalBalance !== 'CREDIT') {
        throw createHttpError('Overdraft / OD accounts must have a CREDIT normal balance.', 400);
      }
      metadata = { baseGroup, normalBalance };
    } else if (optionGroup === 'REGISTER_TYPE') {
      const rawBehav = String(rawMeta.baseBehavior || '').trim().toUpperCase();
      const baseBehavior =
        rawBehav === 'OVERDRAFT' || isOverdraftCodePattern(rawCodeInput, label, rawMeta)
          ? 'OVERDRAFT'
          : rawBehav === 'CASH'
            ? 'CASH'
            : 'BANK';
      metadata = baseBehavior === 'OVERDRAFT'
        ? { baseBehavior: 'OVERDRAFT', accountGroup: 'LIABILITY', coaSubType: 'Loans & Borrowings' }
        : { baseBehavior, accountGroup: 'ASSET' };
    } else if (optionGroup === 'ENTRY_TYPE') {
      metadata = {
        requiresEmployee: Boolean(rawMeta.requiresEmployee),
        requireApproval: Boolean(rawMeta.requireApproval)
      };
    } else if (optionGroup === 'ASSET_CATEGORY') {
      metadata = {
        description: String(rawMeta.description || '').trim().slice(0, 200)
      };
    }

    const id = `mo-${optionGroup.toLowerCase().slice(0, 4)}-${Date.now()}-${randHex(2).toLowerCase()}`;
    await pool.query(
      `INSERT INTO \`solar_acc_master_options\`
       (\`id\`, \`option_group\`, \`code\`, \`label\`, \`metadata_json\`, \`is_system\`, \`is_active\`, \`created_by\`)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?)`,
      [id, optionGroup, rawCodeInput, label, JSON.stringify(metadata), String(actor?.name || actor?.email || 'Admin')]
    );

    await this.logAudit(
      pool,
      actor,
      'MASTER_OPTIONS',
      `CREATE_${optionGroup}`,
      id,
      rawCodeInput,
      `Created ${optionGroup.replace(/_/g, ' ').toLowerCase()}: ${label} (${rawCodeInput})`
    );

    const [createdRows]: any = await pool.query('SELECT * FROM `solar_acc_master_options` WHERE `id` = ? LIMIT 1', [id]);
    return this.mapMasterOptionRow(createdRows[0]);
  }

  private async getRegisterBaseBehavior(
    conn: mysql.Pool | mysql.PoolConnection,
    accountType?: string
  ): Promise<'CASH' | 'BANK' | 'OVERDRAFT'> {
    const norm = String(accountType || 'BANK').trim().toUpperCase();
    if (norm === 'CASH') return 'CASH';
    if (OVERDRAFT_EXPLICIT_CODES.has(norm) || norm.includes('OVERDRAFT')) return 'OVERDRAFT';
    if (!norm || norm === 'BANK') return 'BANK';
    try {
      const [rows]: any = await conn.query(
        "SELECT `code`, `label`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE' AND `code` = ? LIMIT 1",
        [norm]
      );
      if (rows?.[0]) {
        const meta = rows[0].metadata_json ? JSON.parse(rows[0].metadata_json) : {};
        const behav = String(meta?.baseBehavior || '').trim().toUpperCase();
        if (behav === 'OVERDRAFT' || isOverdraftCodePattern(rows[0].code, rows[0].label, meta)) {
          return 'OVERDRAFT';
        }
        if (behav === 'CASH') {
          return 'CASH';
        }
      }
    } catch {}
    return 'BANK';
  }

  private async resolveAccountBaseGroup(
    conn: mysql.Pool | mysql.PoolConnection,
    accountType: string
  ): Promise<{ baseGroup: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'; isDebitNormal: boolean }> {
    const norm = String(accountType || '').trim().toUpperCase();
    if (norm === 'ASSET' || norm === 'EXPENSE') return { baseGroup: norm, isDebitNormal: true };
    if (norm === 'LIABILITY' || norm === 'EQUITY' || norm === 'REVENUE') return { baseGroup: norm, isDebitNormal: false };
    try {
      const [rows]: any = await conn.query(
        "SELECT `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? LIMIT 1",
        [norm]
      );
      const meta = rows?.[0]?.metadata_json ? JSON.parse(rows[0].metadata_json) : {};
      const bg = String(meta?.baseGroup || 'EXPENSE').toUpperCase();
      const baseGroup = (['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(bg) ? bg : 'EXPENSE') as
        | 'ASSET'
        | 'LIABILITY'
        | 'EQUITY'
        | 'REVENUE'
        | 'EXPENSE';
      const nb = String(meta?.normalBalance || '').toUpperCase();
      const isDebitNormal =
        nb === 'DEBIT' || nb === 'CREDIT' ? nb === 'DEBIT' : (baseGroup === 'ASSET' || baseGroup === 'EXPENSE');
      return { baseGroup, isDebitNormal };
    } catch {}
    return { baseGroup: 'EXPENSE', isDebitNormal: true };
  }

  private async allocateOverdraftCoaCode(conn: mysql.Pool | mysql.PoolConnection): Promise<string> {
    const [rows]: any = await conn.query('SELECT `code` FROM `solar_acc_accounts`');
    const usedCodes = new Set((rows || []).map((r: any) => String(r.code || '').trim()));
    for (let num = 2051; num <= 2099; num++) {
      const candidate = String(num);
      if (!usedCodes.has(candidate)) return candidate;
    }
    for (let num = 2401; num <= 2999; num++) {
      const candidate = String(num);
      if (!usedCodes.has(candidate)) return candidate;
    }
    return `20${randDigits(3)}`;
  }

  private async migrateOverdraftAccounts(pool: mysql.Pool): Promise<void> {
    let changed = false;

    // 1. Upgrade any custom Overdraft REGISTER_TYPE master options to baseBehavior = 'OVERDRAFT'
    const [regOpts]: any = await pool.query(
      "SELECT * FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE'"
    );
    const odRegCodes = new Set<string>(Array.from(OVERDRAFT_EXPLICIT_CODES));
    for (const opt of regOpts || []) {
      let meta: any = {};
      try {
        if (opt.metadata_json) meta = JSON.parse(opt.metadata_json);
      } catch {}
      if (isOverdraftCodePattern(opt.code, opt.label, meta)) {
        odRegCodes.add(String(opt.code || '').toUpperCase());
        if (String(meta.baseBehavior || '').toUpperCase() !== 'OVERDRAFT' || String(meta.accountGroup || '').toUpperCase() !== 'LIABILITY') {
          const nextMeta = { ...meta, baseBehavior: 'OVERDRAFT', accountGroup: 'LIABILITY', coaSubType: 'Loans & Borrowings' };
          await pool.query('UPDATE `solar_acc_master_options` SET `metadata_json` = ? WHERE `id` = ?', [
            JSON.stringify(nextMeta),
            opt.id
          ]);
          changed = true;
        }
      }
    }

    // 2. Upgrade any custom Overdraft ACCOUNT_TYPE master options misclassified under ASSET
    const [accOpts]: any = await pool.query(
      "SELECT * FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE'"
    );
    for (const opt of accOpts || []) {
      let meta: any = {};
      try {
        if (opt.metadata_json) meta = JSON.parse(opt.metadata_json);
      } catch {}
      if (isOverdraftCodePattern(opt.code, opt.label, {}) && String(meta.baseGroup || '').toUpperCase() === 'ASSET') {
        await pool.query('UPDATE `solar_acc_master_options` SET `metadata_json` = ? WHERE `id` = ?', [
          JSON.stringify({ ...meta, baseGroup: 'LIABILITY', normalBalance: 'CREDIT' }),
          opt.id
        ]);
        changed = true;
      }
    }

    // 3. Reclassify existing Overdraft / OD bank accounts and their linked COA ledgers
    const [bankRows]: any = await pool.query('SELECT * FROM `solar_acc_bank_accounts`');
    const [coaRows]: any = await pool.query('SELECT * FROM `solar_acc_accounts`');
    const coaById = new Map<string, any>((coaRows || []).map((c: any) => [c.id, c]));

    const nonOdBanks = (bankRows || []).filter((b: any) => {
      const code = String(b.account_type || '').toUpperCase();
      return !odRegCodes.has(code) && !isOverdraftTextPattern(b.account_name);
    });
    const nonOdCoaIds = new Set<string>(nonOdBanks.map((b: any) => String(b.coa_account_id || '')).filter(Boolean));
    const coreAssetCoaIds = new Set<string>(['acc-1010', 'acc-1020', 'acc-1090', 'acc-1100', 'acc-1150', 'acc-1200', 'acc-1500', 'acc-1590']);

    const odBanks = (bankRows || []).filter((b: any) => {
      const code = String(b.account_type || '').toUpperCase();
      return odRegCodes.has(code) || isOverdraftTextPattern(b.account_name);
    });

    for (const b of odBanks) {
      const curType = String(b.account_type || '').toUpperCase();
      if (!odRegCodes.has(curType)) {
        await pool.query("UPDATE `solar_acc_bank_accounts` SET `account_type` = 'OVERDRAFT' WHERE `id` = ?", [b.id]);
        changed = true;
      }

      const currentCoaId = String(b.coa_account_id || '').trim();
      const linkedCoa = currentCoaId ? coaById.get(currentCoaId) : null;
      const isSharedOrMissingAssetCoa =
        !linkedCoa ||
        coreAssetCoaIds.has(currentCoaId) ||
        nonOdCoaIds.has(currentCoaId);

      if (isSharedOrMissingAssetCoa) {
        const cleanSuffix = String(b.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
        const dedicatedCoaId = `acc-od-${cleanSuffix}`.slice(0, 64);
        let existingDedicated = coaById.get(dedicatedCoaId);
        if (!existingDedicated) {
          const newCode = await this.allocateOverdraftCoaCode(pool);
          const coaName = String(b.account_name || 'Overdraft Account').trim();
          const openingLiability = round2(-Number(b.opening_balance || 0));
          const currentLiability = round2(-Number(b.current_balance || 0));
          await pool.query(
            `INSERT INTO \`solar_acc_accounts\` (\`id\`, \`code\`, \`name\`, \`account_type\`, \`sub_type\`, \`description\`, \`opening_balance\`, \`current_balance\`, \`is_system\`, \`is_active\`)
             VALUES (?, ?, ?, 'LIABILITY', 'Loans & Borrowings', ?, ?, ?, 0, ?)`,
            [
              dedicatedCoaId,
              newCode,
              coaName,
              `Auto-migrated Overdraft / OD borrowing ledger for ${coaName}`,
              openingLiability,
              currentLiability,
              b.is_active === 0 ? 0 : 1
            ]
          );
          existingDedicated = { id: dedicatedCoaId, code: newCode, name: coaName, account_type: 'LIABILITY', sub_type: 'Loans & Borrowings' };
          coaById.set(dedicatedCoaId, existingDedicated);
          changed = true;
        }

        if (currentCoaId !== dedicatedCoaId) {
          await pool.query('UPDATE `solar_acc_bank_accounts` SET `coa_account_id` = ? WHERE `id` = ?', [
            dedicatedCoaId,
            b.id
          ]);
          changed = true;
        }

        // Safely move historical journal lines belonging to this OD bank register off the shared Asset COA onto its Liability COA
        if (currentCoaId) {
          const [directMoveRes]: any = await pool.query(
            `UPDATE \`solar_acc_journal_lines\`
             SET \`account_id\` = ?, \`account_code\` = ?, \`account_name\` = ?
             WHERE \`account_id\` = ? AND \`bank_account_id\` = ?`,
            [dedicatedCoaId, existingDedicated.code, existingDedicated.name, currentCoaId, b.id]
          );
          if (Number(directMoveRes?.affectedRows || 0) > 0) changed = true;

          // Backfill & move legacy journal lines linked by source record tables where bank_account_id was blank
          const sourceQueries: Array<[string, string, string]> = [
            ['CUSTOMER_RECEIPT', 'solar_payments', 'bank_account_id'],
            ['VENDOR_PAYMENT', 'solar_acc_vendor_payments', 'bank_account_id'],
            ['VENDOR_SALES_RECEIPT', 'solar_vendor_sales_payments', 'bank_account_id'],
            ['EXPENSE_PAYMENT', 'solar_expenses', 'bank_account_id'],
            ['ASSET_PURCHASE', 'solar_acc_fixed_assets', 'payment_bank_account_id'],
            ['SALES_RETURN_REFUND', 'solar_sales_returns', 'bank_account_id'],
            ['PURCHASE_RETURN_REFUND', 'solar_purchase_returns', 'bank_account_id'],
            ['SUSPENSE_TRANSFER', 'solar_acc_suspense_transfers', 'bank_account_id']
          ];
          const jeIdsToMove = new Set<string>();
          for (const [refType, tbl, col] of sourceQueries) {
            const [sRows]: any = await pool.query(
              `SELECT je.\`id\` FROM \`solar_acc_journal_entries\` je
               INNER JOIN \`${tbl}\` src ON src.\`id\` = je.\`reference_id\`
               WHERE je.\`reference_type\` = ? AND src.\`${col}\` = ?`,
              [refType, b.id]
            ).catch(() => [[]]);
            for (const r of sRows || []) {
              if (r.id) jeIdsToMove.add(String(r.id));
            }
          }
          if (jeIdsToMove.size > 0) {
            const idList = Array.from(jeIdsToMove);
            const placeholders = idList.map(() => '?').join(', ');
            const [legacyRes]: any = await pool.query(
              `UPDATE \`solar_acc_journal_lines\`
               SET \`account_id\` = ?, \`account_code\` = ?, \`account_name\` = ?, \`bank_account_id\` = ?
               WHERE \`account_id\` = ? AND \`journal_id\` IN (${placeholders}) AND (\`bank_account_id\` IS NULL OR \`bank_account_id\` = '')`,
              [dedicatedCoaId, existingDedicated.code, existingDedicated.name, b.id, currentCoaId, ...idList]
            );
            if (Number(legacyRes?.affectedRows || 0) > 0) changed = true;
          }

          // Contra transfers referencing this OD bank without bank_account_id on lines
          const [trRows]: any = await pool.query(
            'SELECT `id`, `from_account_id`, `to_account_id` FROM `solar_acc_bank_transfers` WHERE `from_account_id` = ? OR `to_account_id` = ?',
            [b.id, b.id]
          ).catch(() => [[]]);
          for (const tr of trRows || []) {
            if (tr.to_account_id === b.id) {
              const [r1]: any = await pool.query(
                `UPDATE \`solar_acc_journal_lines\` l
                 INNER JOIN \`solar_acc_journal_entries\` je ON je.\`id\` = l.\`journal_id\`
                 SET l.\`account_id\` = ?, l.\`account_code\` = ?, l.\`account_name\` = ?, l.\`bank_account_id\` = ?
                 WHERE je.\`reference_type\` = 'CONTRA_TRANSFER' AND je.\`reference_id\` = ? AND l.\`account_id\` = ? AND l.\`debit\` > 0 AND (l.\`bank_account_id\` IS NULL OR l.\`bank_account_id\` = '')`,
                [dedicatedCoaId, existingDedicated.code, existingDedicated.name, b.id, tr.id, currentCoaId]
              ).catch(() => [{}]);
              if (Number(r1?.affectedRows || 0) > 0) changed = true;
            }
            if (tr.from_account_id === b.id) {
              const [r2]: any = await pool.query(
                `UPDATE \`solar_acc_journal_lines\` l
                 INNER JOIN \`solar_acc_journal_entries\` je ON je.\`id\` = l.\`journal_id\`
                 SET l.\`account_id\` = ?, l.\`account_code\` = ?, l.\`account_name\` = ?, l.\`bank_account_id\` = ?
                 WHERE je.\`reference_type\` = 'CONTRA_TRANSFER' AND je.\`reference_id\` = ? AND l.\`account_id\` = ? AND l.\`credit\` > 0 AND (l.\`bank_account_id\` IS NULL OR l.\`bank_account_id\` = '')`,
                [dedicatedCoaId, existingDedicated.code, existingDedicated.name, b.id, tr.id, currentCoaId]
              ).catch(() => [{}]);
              if (Number(r2?.affectedRows || 0) > 0) changed = true;
            }
          }
        }
      } else if (linkedCoa) {
        // Dedicated existing COA row — reclassify in place preserving ID, code, and journal lines
        const cls = await this.resolveAccountBaseGroup(pool, linkedCoa.account_type);
        const needsSubType = String(linkedCoa.sub_type || '').toLowerCase() !== 'loans & borrowings';
        if (cls.baseGroup !== 'LIABILITY' || needsSubType) {
          const nextOb = cls.isDebitNormal
            ? round2(-Number(linkedCoa.opening_balance || 0))
            : round2(Number(linkedCoa.opening_balance || 0));
          await pool.query(
            "UPDATE `solar_acc_accounts` SET `account_type` = 'LIABILITY', `sub_type` = 'Loans & Borrowings', `opening_balance` = ? WHERE `id` = ?",
            [nextOb, linkedCoa.id]
          );
          linkedCoa.account_type = 'LIABILITY';
          linkedCoa.sub_type = 'Loans & Borrowings';
          changed = true;
        }
      }
    }

    // 4. Reclassify any standalone non-system Overdraft-named COA ledgers sitting under ASSET
    const [refreshedCoaRows]: any = await pool.query('SELECT * FROM `solar_acc_accounts` WHERE `is_system` = 0');
    for (const c of refreshedCoaRows || []) {
      if (coreAssetCoaIds.has(c.id)) continue;
      if (!isOverdraftTextPattern(c.name) && !OVERDRAFT_EXPLICIT_CODES.has(String(c.account_type || '').toUpperCase())) continue;
      const cls = await this.resolveAccountBaseGroup(pool, c.account_type);
      if (cls.baseGroup === 'ASSET') {
        const nextOb = cls.isDebitNormal
          ? round2(-Number(c.opening_balance || 0))
          : round2(Number(c.opening_balance || 0));
        await pool.query(
          "UPDATE `solar_acc_accounts` SET `account_type` = 'LIABILITY', `sub_type` = 'Loans & Borrowings', `opening_balance` = ? WHERE `id` = ?",
          [nextOb, c.id]
        );
        changed = true;
      }
    }

    if (changed) {
      await this.recalculateAccountBalances(pool);
      await this.logAudit(
        pool,
        { id: 'system', name: 'System Migration', role: 'Admin' },
        'ACCOUNTS',
        'MIGRATE_OVERDRAFT_CLASSIFICATION',
        'acc-2050',
        'OVERDRAFT',
        'Automatically reclassified Overdraft / OD accounts from Assets to Liabilities (Loans & Borrowings)'
      ).catch(() => {});
    }
  }

  private mapCreditorRow(r: any): any {
    return {
      id: r.id,
      creditorCode: r.creditor_code || '',
      name: r.name,
      companyName: r.company_name || '',
      creditorType: r.creditor_type || 'Service Provider',
      contactPerson: r.contact_person || '',
      phone: r.phone || '',
      email: r.email || '',
      panNumber: r.pan_number || '',
      gstNumber: r.gst_number || '',
      address: r.address || '',
      notes: r.notes || '',
      isActive: r.is_active !== 0,
      createdBy: r.created_by || '',
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }

  public async getCreditors(pool: mysql.Pool): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query(
      'SELECT * FROM `solar_acc_creditors` WHERE `is_active` = 1 ORDER BY `name` ASC, `created_at` DESC'
    );
    return (rows || []).map((r: any) => this.mapCreditorRow(r));
  }

  public async searchCreditors(
    pool: mysql.Pool,
    options?: { q?: string; page?: number; limit?: number }
  ): Promise<{
    data: any[];
    pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
  }> {
    await this.ensureAccountingSchema(pool);
    const q = String(options?.q || '').trim();
    const page = Math.max(1, Math.floor(Number(options?.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(options?.limit) || 20)));
    const offset = (page - 1) * limit;

    const whereParts: string[] = ['`is_active` = 1'];
    const params: any[] = [];

    if (q) {
      const like = `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`;
      const digits = q.replace(/\D/g, '');
      const textMatch = `(
        LOWER(\`name\`) LIKE LOWER(?)
        OR LOWER(COALESCE(\`company_name\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`creditor_code\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`id\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`contact_person\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`phone\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`email\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`pan_number\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`gst_number\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`creditor_type\`, '')) LIKE LOWER(?)
      )`;
      if (digits.length >= 3) {
        const phoneDigitsLike = `%${digits}%`;
        whereParts.push(`(${textMatch} OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(\`phone\`, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?)`);
        params.push(like, like, like, like, like, like, like, like, like, like, phoneDigitsLike);
      } else {
        whereParts.push(textMatch);
        params.push(like, like, like, like, like, like, like, like, like, like);
      }
    }

    const whereSql = `WHERE ${whereParts.join(' AND ')}`;
    const [countRows]: any = await pool.query(
      `SELECT COUNT(*) AS total FROM \`solar_acc_creditors\` ${whereSql}`,
      params
    );
    const total = Number(countRows?.[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows]: any = await pool.query(
      `SELECT * FROM \`solar_acc_creditors\` ${whereSql} ORDER BY \`name\` ASC, \`created_at\` DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const data = (rows || []).map((r: any) => this.mapCreditorRow(r));
    return {
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: offset + data.length < total
      }
    };
  }

  public async createCreditor(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const name = String(data?.name || '').trim().replace(/\s+/g, ' ');
    if (!name || name.length < 2) {
      throw createHttpError('Creditor / Payee Name is required (at least 2 characters).', 400);
    }
    if (name.length > 200) {
      throw createHttpError('Creditor / Payee Name must be 200 characters or fewer.', 400);
    }

    const companyName = String(data?.companyName || '').trim().replace(/\s+/g, ' ');
    const creditorType = String(data?.creditorType || 'Service Provider').trim().slice(0, 64) || 'Service Provider';
    const contactPerson = String(data?.contactPerson || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    const phone = String(data?.phone || '').trim().slice(0, 64);
    const email = String(data?.email || '').trim().toLowerCase().slice(0, 200);
    const panNumber = String(data?.panNumber || '').trim().toUpperCase().replace(/\s+/g, '');
    const gstNumber = String(data?.gstNumber || '').trim().toUpperCase().replace(/\s+/g, '');
    const address = String(data?.address || '').trim();
    const notes = String(data?.notes || '').trim();
    const requestedCode = String(data?.creditorCode || '').trim().toUpperCase().replace(/\s+/g, '');

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw createHttpError('Please enter a valid email address for the creditor.', 400);
    }
    if (panNumber && !/^[A-Z0-9]{10}$/.test(panNumber)) {
      throw createHttpError('PAN number must be 10 alphanumeric characters (leave blank if unavailable).', 400);
    }
    if (gstNumber && !/^[A-Z0-9]{15}$/.test(gstNumber)) {
      throw createHttpError('GSTIN must be 15 alphanumeric characters (leave blank if unregistered).', 400);
    }

    const phoneDigits = phone.replace(/\D/g, '');
    const phoneLast10 = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [existingRows]: any = await conn.query(
        'SELECT `id`, `creditor_code`, `name`, `phone`, `email`, `pan_number`, `gst_number` FROM `solar_acc_creditors` FOR UPDATE'
      );
      const normName = name.toLowerCase();
      const existingCodes = new Set<string>();
      for (const row of existingRows || []) {
        const exCode = String(row.creditor_code || '').trim().toUpperCase();
        if (exCode) existingCodes.add(exCode);
        if (requestedCode && exCode && exCode === requestedCode) {
          throw createHttpError(`Creditor code "${requestedCode}" already exists.`, 409);
        }
        if (String(row.name || '').trim().replace(/\s+/g, ' ').toLowerCase() === normName) {
          throw createHttpError(`A creditor named "${name}" already exists.`, 409);
        }
        const exPan = String(row.pan_number || '').trim().toUpperCase();
        if (panNumber && exPan && exPan === panNumber) {
          throw createHttpError(`A creditor with PAN "${panNumber}" already exists (${row.name}).`, 409);
        }
        const exGst = String(row.gst_number || '').trim().toUpperCase();
        if (gstNumber && exGst && exGst === gstNumber) {
          throw createHttpError(`A creditor with GSTIN "${gstNumber}" already exists (${row.name}).`, 409);
        }
        const exEmail = String(row.email || '').trim().toLowerCase();
        if (email && exEmail && exEmail === email) {
          throw createHttpError(`A creditor with email "${email}" already exists (${row.name}).`, 409);
        }
        if (phoneDigits.length >= 7) {
          const exDigits = String(row.phone || '').replace(/\D/g, '');
          const exLast10 = exDigits.length >= 10 ? exDigits.slice(-10) : exDigits;
          if (exDigits && (exDigits === phoneDigits || (phoneLast10.length >= 10 && exLast10 === phoneLast10))) {
            throw createHttpError(`A creditor with phone "${phone}" already exists (${row.name}).`, 409);
          }
        }
      }

      let creditorCode = requestedCode;
      if (!creditorCode) {
        for (let attempt = 0; attempt < 10; attempt++) {
          const candidate = `CRD-${randDigits(4)}`;
          if (!existingCodes.has(candidate)) {
            creditorCode = candidate;
            break;
          }
        }
        if (!creditorCode) creditorCode = `CRD-${randHex(3)}`;
      }

      const id = `crd-${Date.now()}-${randHex(2).toLowerCase()}`;
      await conn.query(
        `INSERT INTO \`solar_acc_creditors\`
         (\`id\`, \`creditor_code\`, \`name\`, \`company_name\`, \`creditor_type\`, \`contact_person\`, \`phone\`, \`email\`, \`pan_number\`, \`gst_number\`, \`address\`, \`notes\`, \`is_active\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [
          id,
          creditorCode,
          name,
          companyName || name,
          creditorType,
          contactPerson || name,
          phone,
          email,
          panNumber,
          gstNumber,
          address,
          notes,
          String(actor?.name || actor?.email || 'Admin')
        ]
      );

      await this.logAudit(
        conn,
        actor,
        'CREDITORS',
        'CREATE_CREDITOR',
        id,
        creditorCode,
        `Created creditor ${name} (${creditorCode})`
      );

      const [createdRows]: any = await conn.query('SELECT * FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1', [id]);
      await conn.commit();
      return this.mapCreditorRow(createdRows[0]);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private async logAudit(
    conn: mysql.Pool | mysql.PoolConnection,
    actor: any,
    moduleName: string,
    action: string,
    entityId: string,
    entityRef: string,
    summary: string,
    details?: any
  ): Promise<void> {
    const id = `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    await conn.query(
      `INSERT INTO \`solar_acc_audit_logs\` (\`id\`, \`actor_id\`, \`actor_name\`, \`actor_role\`, \`module\`, \`action\`, \`entity_id\`, \`entity_ref\`, \`summary\`, \`details_json\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(actor?.id || 'system'),
        String(actor?.name || actor?.email || 'System'),
        String(actor?.role || 'Admin'),
        moduleName,
        action,
        entityId,
        entityRef,
        summary,
        details ? JSON.stringify(details) : null
      ]
    );
  }

  private async getSettingsRow(conn: mysql.Pool | mysql.PoolConnection): Promise<any> {
    const [rows]: any = await conn.query("SELECT * FROM `solar_acc_settings` WHERE `id` = 'default' LIMIT 1");
    return rows?.[0] || {
      id: 'default',
      fiscal_year_start_month: 4,
      active_fiscal_year: '2026-27',
      lock_date: null,
      currency: 'INR',
      approval_threshold: 10000,
      require_expense_approval: 1,
      auto_post_erp_vouchers: 1,
      journal_prefix: 'JV-',
      bill_prefix: 'BILL-',
      voucher_prefix: 'VOU-',
      default_cash_account_id: 'acc-1010',
      default_bank_account_id: 'acc-1020',
      default_ar_account_id: 'acc-1100',
      default_ap_account_id: 'acc-2010',
      default_sales_account_id: 'acc-4010',
      default_cogs_account_id: 'acc-5010',
      default_output_gst_account_id: 'acc-2100',
      default_input_gst_account_id: 'acc-1150',
      default_tds_account_id: 'acc-2150',
      default_payroll_account_id: 'acc-5030',
      default_dep_expense_account_id: 'acc-5060',
      default_disposal_gain_loss_account_id: 'acc-4090',
      default_suspense_account_id: 'acc-2400',
      default_suspense_clearing_account_id: 'acc-1090'
    };
  }

  private async assertNotLockedDate(conn: mysql.Pool | mysql.PoolConnection, entryDate: string): Promise<void> {
    const settings = await this.getSettingsRow(conn);
    const lockDate = toSqlDate(settings.lock_date);
    if (lockDate && entryDate <= lockDate) {
      throw new Error(`Accounting period is locked on or before ${lockDate}. Choose a later date or unlock the period in Finance Settings.`);
    }
  }

  public async recalculateAccountBalances(conn: mysql.Pool | mysql.PoolConnection): Promise<void> {
    const [accounts]: any = await conn.query('SELECT `id`, `account_type`, `opening_balance` FROM `solar_acc_accounts`');
    const [optRows]: any = await conn.query(
      "SELECT `code`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE'"
    ).catch(() => [[]]);
    const debitNormalMap = new Map<string, boolean>([
      ['ASSET', true],
      ['EXPENSE', true],
      ['LIABILITY', false],
      ['EQUITY', false],
      ['REVENUE', false]
    ]);
    for (const opt of optRows || []) {
      const code = String(opt.code || '').toUpperCase();
      if (!code) continue;
      let meta: any = {};
      try {
        if (opt.metadata_json) meta = JSON.parse(opt.metadata_json);
      } catch {}
      const normal = String(meta.normalBalance || '').toUpperCase();
      const baseGroup = String(meta.baseGroup || '').toUpperCase();
      if (normal === 'DEBIT' || normal === 'CREDIT') {
        debitNormalMap.set(code, normal === 'DEBIT');
      } else if (baseGroup === 'ASSET' || baseGroup === 'EXPENSE') {
        debitNormalMap.set(code, true);
      } else if (baseGroup === 'LIABILITY' || baseGroup === 'EQUITY' || baseGroup === 'REVENUE') {
        debitNormalMap.set(code, false);
      }
    }

    const [sums]: any = await conn.query(`
      SELECT l.\`account_id\`, SUM(l.\`debit\`) AS sum_debit, SUM(l.\`credit\`) AS sum_credit
      FROM \`solar_acc_journal_lines\` l
      INNER JOIN \`solar_acc_journal_entries\` e ON e.\`id\` = l.\`journal_id\`
      WHERE e.\`status\` IN ('POSTED', 'REVERSED')
      GROUP BY l.\`account_id\`
    `);
    const sumMap = new Map<string, { debit: number; credit: number }>();
    for (const row of sums || []) {
      sumMap.set(row.account_id, {
        debit: Number(row.sum_debit) || 0,
        credit: Number(row.sum_credit) || 0
      });
    }
    for (const acc of accounts || []) {
      const opening = Number(acc.opening_balance) || 0;
      const totals = sumMap.get(acc.id) || { debit: 0, credit: 0 };
      const accType = String(acc.account_type || '').toUpperCase();
      const isDebitNormal = debitNormalMap.has(accType)
        ? Boolean(debitNormalMap.get(accType))
        : (accType === 'ASSET' || accType === 'EXPENSE');
      const balance = isDebitNormal
        ? round2(opening + totals.debit - totals.credit)
        : round2(opening + totals.credit - totals.debit);
      await conn.query('UPDATE `solar_acc_accounts` SET `current_balance` = ? WHERE `id` = ?', [balance, acc.id]);
    }
  }

  private async insertAndPostJournalTx(
    conn: mysql.PoolConnection,
    params: {
      entryNumber?: string;
      entryDate: string;
      referenceType: string;
      referenceId: string;
      referenceNumber: string;
      narration: string;
      status?: 'DRAFT' | 'POSTED';
      lines: Array<{
        accountId: string;
        description?: string;
        projectId?: string;
        projectTitle?: string;
        partyType?: string;
        partyId?: string;
        partyName?: string;
        bankAccountId?: string;
        debit: number;
        credit: number;
      }>;
    },
    actor: any
  ): Promise<string> {
    const settings = await this.getSettingsRow(conn);
    const prefix = settings.journal_prefix || 'JV-';
    const entryDate = toSqlDate(params.entryDate) || todaySql();
    const status = params.status || 'POSTED';

    if (status === 'POSTED') {
      await this.assertNotLockedDate(conn, entryDate);
    }

    const cleanLines = (params.lines || []).filter(
      l => l.accountId && (round2(l.debit) > 0 || round2(l.credit) > 0)
    );
    if (cleanLines.length < 2) {
      throw new Error('A journal entry requires at least 2 valid debit/credit lines.');
    }

    let totalDebit = 0;
    let totalCredit = 0;
    for (const l of cleanLines) {
      const d = round2(l.debit);
      const c = round2(l.credit);
      if (d < 0 || c < 0) throw new Error('Debit and credit amounts must be non-negative.');
      if (d > 0 && c > 0) throw new Error('Each journal line must be either a Debit or a Credit, not both.');
      totalDebit = round2(totalDebit + d);
      totalCredit = round2(totalCredit + c);
    }

    if (status === 'POSTED' && Math.abs(totalDebit - totalCredit) >= 0.01) {
      throw new Error(`Double-entry imbalance: Total Debit (${totalDebit.toFixed(2)}) must equal Total Credit (${totalCredit.toFixed(2)}).`);
    }

    const [accRows]: any = await conn.query('SELECT `id`, `code`, `name` FROM `solar_acc_accounts`');
    const accMap = new Map<string, { code: string; name: string }>();
    for (const r of accRows || []) {
      accMap.set(r.id, { code: r.code, name: r.name });
    }

    const id = `je-${Date.now()}-${randHex(3)}`;
    const entryNumber =
      params.entryNumber ||
      `${prefix}${entryDate.replace(/-/g, '')}-${randDigits(4)}-${randHex(1)}`;

    await conn.query(
      `INSERT INTO \`solar_acc_journal_entries\`
       (\`id\`, \`entry_number\`, \`entry_date\`, \`reference_type\`, \`reference_id\`, \`reference_number\`, \`narration\`, \`total_debit\`, \`total_credit\`, \`status\`, \`posted_by\`, \`posted_at\`, \`created_by\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        entryNumber,
        entryDate,
        params.referenceType || 'MANUAL',
        params.referenceId || '',
        params.referenceNumber || '',
        params.narration || 'Accounting Journal Entry',
        totalDebit,
        totalCredit,
        status,
        status === 'POSTED' ? String(actor?.name || 'Admin') : '',
        status === 'POSTED' ? new Date().toISOString() : null,
        String(actor?.name || 'Admin')
      ]
    );

    let order = 1;
    for (const l of cleanLines) {
      const meta = accMap.get(l.accountId);
      if (!meta) {
        throw new Error(`Invalid Chart of Accounts ID referenced in journal line: ${l.accountId}`);
      }
      await conn.query(
        `INSERT INTO \`solar_acc_journal_lines\`
         (\`id\`, \`journal_id\`, \`line_order\`, \`account_id\`, \`account_code\`, \`account_name\`, \`description\`, \`project_id\`, \`project_title\`, \`party_type\`, \`party_id\`, \`party_name\`, \`bank_account_id\`, \`debit\`, \`credit\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `jl-${Date.now()}-${order}-${Math.floor(Math.random() * 1000)}`,
          id,
          order++,
          l.accountId,
          meta.code,
          meta.name,
          l.description || '',
          l.projectId || '',
          l.projectTitle || '',
          l.partyType || 'NONE',
          l.partyId || '',
          l.partyName || '',
          String(l.bankAccountId || '').trim(),
          round2(l.debit),
          round2(l.credit)
        ]
      );
    }

    if (status === 'POSTED') {
      await this.recalculateAccountBalances(conn);
    }

    return id;
  }

  public async getWorkspace(pool: mysql.Pool): Promise<any> {
    await this.ensureAccountingSchema(pool);

    const [
      [accounts],
      [entries],
      [lines],
      [bankAccounts],
      [bankTransfers],
      [bankReconciliations],
      [vendorBills],
      [vendorPayments],
      [tdsEntries],
      [budgets],
      [fixedAssets],
      [depLogs],
      [settingsRows],
      [auditLogs],
      [masterOptionsRows],
      [creditorRows],
      [suspenseRows],
      [suspenseTransferRows]
    ]: any = await Promise.all([
      pool.query('SELECT * FROM `solar_acc_accounts` ORDER BY `code` ASC'),
      pool.query('SELECT * FROM `solar_acc_journal_entries` ORDER BY `entry_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_journal_lines` ORDER BY `line_order` ASC'),
      pool.query('SELECT * FROM `solar_acc_bank_accounts` ORDER BY `is_primary` DESC, `account_type` ASC, `account_name` ASC'),
      pool.query('SELECT * FROM `solar_acc_bank_transfers` ORDER BY `transfer_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_bank_reconciliations` ORDER BY `statement_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_vendor_bills` ORDER BY `bill_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_vendor_payments` ORDER BY `payment_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_tds_entries` ORDER BY `deduction_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_budgets` ORDER BY `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_fixed_assets` ORDER BY `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_asset_depreciation` ORDER BY `run_date` DESC, `created_at` DESC'),
      pool.query("SELECT * FROM `solar_acc_settings` WHERE `id` = 'default' LIMIT 1"),
      pool.query('SELECT * FROM `solar_acc_audit_logs` ORDER BY `created_at` DESC LIMIT 200'),
      pool.query('SELECT * FROM `solar_acc_master_options` WHERE `is_active` = 1 ORDER BY `option_group` ASC, `is_system` DESC, `label` ASC'),
      pool.query('SELECT * FROM `solar_acc_creditors` WHERE `is_active` = 1 ORDER BY `name` ASC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_suspense_entries` ORDER BY `transaction_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_suspense_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC')
    ]);

    const sourceBankMaps = await this.resolveBankRegisterMaps(pool);
    const entryMetaMap = new Map<string, { refType: string; refId: string }>();
    const entryNumberMap = new Map<string, string>();
    for (const e of entries || []) {
      entryMetaMap.set(e.id, {
        refType: String(e.reference_type || '').trim().toUpperCase(),
        refId: String(e.reference_id || '').trim()
      });
      entryNumberMap.set(e.id, e.entry_number || '');
    }
    const transferMap = new Map<string, any>((bankTransfers || []).map((t: any) => [t.id, t]));
    const coaCounts = new Map<string, number>();
    const coaFirstBank = new Map<string, string>();
    for (const b of bankAccounts || []) {
      if (b.coa_account_id) {
        coaCounts.set(b.coa_account_id, (coaCounts.get(b.coa_account_id) || 0) + 1);
        if (!coaFirstBank.has(b.coa_account_id)) coaFirstBank.set(b.coa_account_id, b.id);
      }
    }
    const coaToUniqueBankId = new Map<string, string>();
    for (const [coaId, cnt] of coaCounts.entries()) {
      if (cnt === 1 && coaFirstBank.has(coaId)) coaToUniqueBankId.set(coaId, coaFirstBank.get(coaId)!);
    }

    const resolveLineBankAccountId = (l: any): string => {
      const explicit = String(l.bank_account_id || '').trim();
      if (explicit) return explicit;
      const meta = entryMetaMap.get(l.journal_id);
      if (meta?.refId) {
        if (meta.refType === 'CUSTOMER_RECEIPT') {
          const bid = sourceBankMaps.paymentBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'VENDOR_PAYMENT') {
          const bid = sourceBankMaps.vendorPaymentBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'VENDOR_SALES_RECEIPT') {
          const bid = sourceBankMaps.vsiPaymentBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'EXPENSE_PAYMENT') {
          const bid = sourceBankMaps.expenseBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'ASSET_PURCHASE') {
          const bid = sourceBankMaps.assetPurchaseBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'SALES_RETURN_REFUND') {
          const bid = sourceBankMaps.salesReturnBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'PURCHASE_RETURN_REFUND') {
          const bid = sourceBankMaps.purchaseReturnBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'SUSPENSE_TRANSFER') {
          const bid = sourceBankMaps.suspenseTransferBankById.get(meta.refId);
          if (bid) return bid;
        } else if (meta.refType === 'CONTRA_TRANSFER') {
          const tr = transferMap.get(meta.refId);
          if (tr) return Number(l.debit || 0) > 0 ? String(tr.to_account_id || '') : String(tr.from_account_id || '');
        }
      }
      if (coaToUniqueBankId.has(l.account_id)) {
        return coaToUniqueBankId.get(l.account_id)!;
      }
      return '';
    };

    const rawLinesByJournal = new Map<string, any[]>();
    for (const l of lines || []) {
      const arr = rawLinesByJournal.get(l.journal_id) || [];
      arr.push(l);
      rawLinesByJournal.set(l.journal_id, arr);
    }

    const linesByJournal = new Map<string, any[]>();
    for (const l of lines || []) {
      let resolvedBankId = resolveLineBankAccountId(l);
      if (!resolvedBankId) {
        const meta = entryMetaMap.get(l.journal_id);
        if (meta?.refType === 'REVERSAL' && meta.refId) {
          const origLines = rawLinesByJournal.get(meta.refId) || [];
          const matchOrig = origLines.find(
            (ol: any) =>
              ol.account_id === l.account_id &&
              Math.abs(round2(Number(ol.debit || 0)) - round2(Number(l.credit || 0))) < 0.01 &&
              Math.abs(round2(Number(ol.credit || 0)) - round2(Number(l.debit || 0))) < 0.01
          );
          if (matchOrig) resolvedBankId = resolveLineBankAccountId(matchOrig);
        }
      }
      const arr = linesByJournal.get(l.journal_id) || [];
      arr.push({
        id: l.id,
        journalId: l.journal_id,
        lineOrder: Number(l.line_order) || 0,
        accountId: l.account_id,
        accountCode: l.account_code || '',
        accountName: l.account_name || '',
        description: l.description || '',
        projectId: l.project_id || '',
        projectTitle: l.project_title || '',
        partyType: l.party_type || 'NONE',
        partyId: l.party_id || '',
        partyName: l.party_name || '',
        bankAccountId: resolvedBankId || undefined,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0
      });
      linesByJournal.set(l.journal_id, arr);
    }

    const bankNameMap = new Map<string, string>();
    for (const b of bankAccounts || []) bankNameMap.set(b.id, b.account_name);
    const billNumMap = new Map<string, string>();
    for (const vb of vendorBills || []) billNumMap.set(vb.id, vb.bill_number);
    const assetMetaMap = new Map<string, { code: string; name: string }>();
    for (const a of fixedAssets || []) assetMetaMap.set(a.id, { code: a.asset_code, name: a.name });

    const sRow = settingsRows?.[0] || {};

    return {
      accounts: (accounts || []).map((a: any) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        accountType: a.account_type,
        subType: a.sub_type || '',
        parentId: a.parent_id || null,
        description: a.description || '',
        openingBalance: Number(a.opening_balance) || 0,
        currentBalance: Number(a.current_balance) || 0,
        isSystem: Boolean(a.is_system),
        isActive: a.is_active !== 0,
        createdAt: a.created_at,
        updatedAt: a.updated_at
      })),
      journals: (entries || []).map((e: any) => ({
        id: e.id,
        entryNumber: e.entry_number,
        entryDate: toSqlDate(e.entry_date) || '',
        referenceType: e.reference_type || '',
        referenceId: e.reference_id || '',
        referenceNumber: e.reference_number || '',
        narration: e.narration || '',
        totalDebit: Number(e.total_debit) || 0,
        totalCredit: Number(e.total_credit) || 0,
        status: e.status || 'DRAFT',
        reversedEntryId: e.reversed_entry_id || null,
        postedBy: e.posted_by || '',
        postedAt: e.posted_at || null,
        createdBy: e.created_by || '',
        lines: linesByJournal.get(e.id) || [],
        createdAt: e.created_at,
        updatedAt: e.updated_at
      })),
      bankAccounts: (bankAccounts || []).map((b: any) => ({
        id: b.id,
        accountName: b.account_name,
        accountType: b.account_type,
        bankName: b.bank_name || '',
        accountNumber: b.account_number || '',
        ifscCode: b.ifsc_code || '',
        branch: b.branch || '',
        coaAccountId: b.coa_account_id || '',
        openingBalance: Number(b.opening_balance) || 0,
        currentBalance: Number(b.current_balance) || 0,
        isPrimary: Boolean(b.is_primary),
        isActive: b.is_active !== 0,
        createdAt: b.created_at,
        updatedAt: b.updated_at
      })),
      bankTransfers: (bankTransfers || []).map((t: any) => ({
        id: t.id,
        transferNumber: t.transfer_number,
        transferDate: toSqlDate(t.transfer_date) || '',
        fromAccountId: t.from_account_id,
        fromAccountName: bankNameMap.get(t.from_account_id) || t.from_account_id,
        toAccountId: t.to_account_id,
        toAccountName: bankNameMap.get(t.to_account_id) || t.to_account_id,
        amount: Number(t.amount) || 0,
        mode: t.mode || 'Bank Transfer',
        referenceNo: t.reference_no || '',
        notes: t.notes || '',
        journalEntryId: t.journal_entry_id || '',
        createdBy: t.created_by || '',
        createdAt: t.created_at
      })),
      bankReconciliations: (bankReconciliations || []).map((r: any) => {
        let clearedTxnIds: string[] = [];
        try {
          if (r.cleared_txn_ids_json) clearedTxnIds = JSON.parse(r.cleared_txn_ids_json);
        } catch {}
        return {
          id: r.id,
          bankAccountId: r.bank_account_id,
          bankAccountName: bankNameMap.get(r.bank_account_id) || '',
          statementDate: toSqlDate(r.statement_date) || '',
          bookBalance: Number(r.book_balance) || 0,
          statementBalance: Number(r.statement_balance) || 0,
          clearedTxnIds,
          difference: Number(r.difference) || 0,
          status: r.status || 'DRAFT',
          notes: r.notes || '',
          reconciledBy: r.reconciled_by || '',
          reconciledAt: r.reconciled_at || undefined,
          createdAt: r.created_at
        };
      }),
      vendorBills: (vendorBills || []).map((vb: any) => {
        let items: any[] = [];
        try {
          if (vb.items_json) items = JSON.parse(vb.items_json);
        } catch {}
        return {
          id: vb.id,
          billNumber: vb.bill_number,
          vendorId: vb.vendor_id,
          vendorName: vb.vendor_name,
          vendorGst: vb.vendor_gst || '',
          poId: vb.po_id || '',
          poNumber: vb.po_number || '',
          projectId: vb.project_id || '',
          projectTitle: vb.project_title || '',
          billDate: toSqlDate(vb.bill_date) || '',
          dueDate: toSqlDate(vb.due_date) || '',
          category: vb.category || 'Material Purchase',
          subtotal: Number(vb.subtotal) || 0,
          cgstAmount: Number(vb.cgst_amount) || 0,
          sgstAmount: Number(vb.sgst_amount) || 0,
          igstAmount: Number(vb.igst_amount) || 0,
          gstAmount: Number(vb.gst_amount) || 0,
          tdsSection: vb.tds_section || '',
          tdsRate: Number(vb.tds_rate) || 0,
          tdsAmount: Number(vb.tds_amount) || 0,
          totalAmount: Number(vb.total_amount) || 0,
          paidAmount: Number(vb.paid_amount) || 0,
          returnedAmount: Number(vb.returned_amount) || 0,
          refundedAmount: Number(vb.refunded_amount) || 0,
          balanceAmount: Number(vb.balance_amount) || 0,
          itcEligible: vb.itc_eligible !== 0,
          status: vb.status || 'OPEN',
          expenseAccountId: vb.expense_account_id || '',
          journalEntryId: vb.journal_entry_id || '',
          notes: vb.notes || '',
          items,
          createdBy: vb.created_by || '',
          createdAt: vb.created_at,
          updatedAt: vb.updated_at
        };
      }),
      vendorPayments: (vendorPayments || []).map((vp: any) => ({
        id: vp.id,
        paymentNumber: vp.payment_number,
        billId: vp.bill_id,
        billNumber: billNumMap.get(vp.bill_id) || vp.bill_id,
        vendorId: vp.vendor_id,
        vendorName: vp.vendor_name,
        paymentDate: toSqlDate(vp.payment_date) || '',
        amount: Number(vp.amount) || 0,
        tdsDeducted: Number(vp.tds_deducted) || 0,
        netPaid: Number(vp.net_paid) || 0,
        bankAccountId: vp.bank_account_id || '',
        bankAccountName: bankNameMap.get(vp.bank_account_id) || '',
        paymentMode: vp.payment_mode || 'Bank NEFT/RTGS',
        referenceNo: vp.reference_no || '',
        notes: vp.notes || '',
        journalEntryId: vp.journal_entry_id || '',
        recordedBy: vp.recorded_by || '',
        createdAt: vp.created_at
      })),
      tdsEntries: (tdsEntries || []).map((t: any) => ({
        id: t.id,
        section: t.section,
        partyType: t.party_type || 'VENDOR',
        partyId: t.party_id || '',
        partyName: t.party_name,
        panNumber: t.pan_number || '',
        sourceType: t.source_type,
        sourceId: t.source_id,
        sourceNumber: t.source_number || '',
        deductionDate: toSqlDate(t.deduction_date) || '',
        grossAmount: Number(t.gross_amount) || 0,
        tdsRate: Number(t.tds_rate) || 0,
        tdsAmount: Number(t.tds_amount) || 0,
        status: t.status || 'DEDUCTED',
        challanNo: t.challan_no || '',
        bsrCode: t.bsr_code || '',
        depositDate: toSqlDate(t.deposit_date),
        createdAt: t.created_at
      })),
      budgets: (budgets || []).map((b: any) => ({
        id: b.id,
        name: b.name,
        fiscalYear: b.fiscal_year,
        periodType: b.period_type || 'ANNUAL',
        periodLabel: b.period_label,
        department: b.department || '',
        category: b.category || '',
        projectId: b.project_id || '',
        projectTitle: b.project_title || '',
        accountId: b.account_id || '',
        allocatedAmount: Number(b.allocated_amount) || 0,
        notes: b.notes || '',
        status: b.status || 'ACTIVE',
        createdBy: b.created_by || '',
        createdAt: b.created_at,
        updatedAt: b.updated_at
      })),
      fixedAssets: (fixedAssets || []).map((f: any) => ({
        id: f.id,
        assetCode: f.asset_code,
        name: f.name,
        category: f.category,
        purchaseDate: toSqlDate(f.purchase_date) || '',
        vendorName: f.vendor_name || '',
        purchaseCost: Number(f.purchase_cost) || 0,
        salvageValue: Number(f.salvage_value) || 0,
        usefulLifeYears: Number(f.useful_life_years) || 5,
        depreciationMethod: f.depreciation_method || 'SLM',
        depreciationRate: Number(f.depreciation_rate) || 0,
        accumulatedDepreciation: Number(f.accumulated_depreciation) || 0,
        bookValue: Number(f.book_value) || 0,
        lastDepreciationDate: toSqlDate(f.last_depreciation_date),
        assetAccountId: f.asset_account_id || 'acc-1500',
        depExpenseAccountId: f.dep_expense_account_id || 'acc-5060',
        location: f.location || '',
        custodian: f.custodian || '',
        status: f.status || 'ACTIVE',
        disposalDate: toSqlDate(f.disposal_date),
        disposalProceeds: Number(f.disposal_proceeds) || 0,
        disposalGainLoss: Number(f.disposal_gain_loss) || 0,
        disposalJournalId: f.disposal_journal_id || null,
        purchaseJournalId: f.purchase_journal_id || null,
        notes: f.notes || '',
        createdAt: f.created_at,
        updatedAt: f.updated_at
      })),
      assetDepreciationLogs: (depLogs || []).map((d: any) => {
        const meta = assetMetaMap.get(d.asset_id);
        return {
          id: d.id,
          assetId: d.asset_id,
          assetCode: meta?.code || '',
          assetName: meta?.name || '',
          periodLabel: d.period_label,
          runDate: toSqlDate(d.run_date) || '',
          openingBookValue: Number(d.opening_book_value) || 0,
          depreciationAmount: Number(d.depreciation_amount) || 0,
          closingBookValue: Number(d.closing_book_value) || 0,
          journalEntryId: d.journal_entry_id || '',
          runBy: d.run_by || '',
          createdAt: d.created_at
        };
      }),
      settings: {
        id: 'default',
        fiscalYearStartMonth: Number(sRow.fiscal_year_start_month) || 4,
        activeFiscalYear: sRow.active_fiscal_year || '2026-27',
        lockDate: toSqlDate(sRow.lock_date),
        currency: sRow.currency || 'INR',
        approvalThreshold: Number(sRow.approval_threshold ?? 10000),
        requireExpenseApproval: sRow.require_expense_approval !== 0,
        autoPostErpVouchers: sRow.auto_post_erp_vouchers !== 0,
        journalPrefix: sRow.journal_prefix || 'JV-',
        billPrefix: sRow.bill_prefix || 'BILL-',
        voucherPrefix: sRow.voucher_prefix || 'VOU-',
        defaultCashAccountId: sRow.default_cash_account_id || 'acc-1010',
        defaultBankAccountId: sRow.default_bank_account_id || 'acc-1020',
        defaultArAccountId: sRow.default_ar_account_id || 'acc-1100',
        defaultApAccountId: sRow.default_ap_account_id || 'acc-2010',
        defaultSalesAccountId: sRow.default_sales_account_id || 'acc-4010',
        defaultCogsAccountId: sRow.default_cogs_account_id || 'acc-5010',
        defaultOutputGstAccountId: sRow.default_output_gst_account_id || 'acc-2100',
        defaultInputGstAccountId: sRow.default_input_gst_account_id || 'acc-1150',
        defaultTdsAccountId: sRow.default_tds_account_id || 'acc-2150',
        defaultPayrollAccountId: sRow.default_payroll_account_id || 'acc-5030',
        defaultDepExpenseAccountId: sRow.default_dep_expense_account_id || 'acc-5060',
        defaultDisposalGainLossAccountId: sRow.default_disposal_gain_loss_account_id || 'acc-4090',
        defaultSuspenseAccountId: sRow.default_suspense_account_id || 'acc-2400',
        defaultSuspenseClearingAccountId: sRow.default_suspense_clearing_account_id || 'acc-1090',
        updatedBy: sRow.updated_by || '',
        updatedAt: sRow.updated_at || ''
      },
      auditLogs: (auditLogs || []).map((l: any) => {
        let details: any = undefined;
        try {
          if (l.details_json) details = JSON.parse(l.details_json);
        } catch {}
        return {
          id: l.id,
          actorId: l.actor_id,
          actorName: l.actor_name,
          actorRole: l.actor_role,
          module: l.module,
          action: l.action,
          entityId: l.entity_id || '',
          entityRef: l.entity_ref || '',
          summary: l.summary,
          details,
          createdAt: l.created_at
        };
      }),
      masterOptions: (masterOptionsRows || []).map((r: any) => this.mapMasterOptionRow(r)),
      creditors: (creditorRows || []).map((r: any) => this.mapCreditorRow(r)),
      suspenseEntries: this.mapSuspenseRows(
        suspenseRows || [],
        suspenseTransferRows || [],
        accounts || [],
        bankAccounts || [],
        entryNumberMap
      )
    };
  }

  private async resolveBankRegisterMaps(poolOrConn: mysql.Pool | mysql.PoolConnection): Promise<{
    paymentBankById: Map<string, string>;
    vendorPaymentBankById: Map<string, string>;
    vsiPaymentBankById: Map<string, string>;
    expenseBankById: Map<string, string>;
    assetPurchaseBankById: Map<string, string>;
    salesReturnBankById: Map<string, string>;
    purchaseReturnBankById: Map<string, string>;
    suspenseTransferBankById: Map<string, string>;
  }> {
    const safeQuery = async (sql: string): Promise<any[]> => {
      try {
        const [rows]: any = await poolOrConn.query(sql);
        return Array.isArray(rows) ? rows : [];
      } catch {
        return [];
      }
    };

    const [
      payRows,
      vPayRows,
      vsiPayRows,
      expRows,
      assetRows,
      srRows,
      prRows,
      suspTransferRows
    ] = await Promise.all([
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_acc_vendor_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_vendor_sales_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_expenses` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `payment_bank_account_id` FROM `solar_acc_fixed_assets` WHERE `payment_bank_account_id` IS NOT NULL AND `payment_bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_sales_returns` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_purchase_returns` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''"),
      safeQuery("SELECT `id`, `bank_account_id` FROM `solar_acc_suspense_transfers` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''")
    ]);

    const toMap = (rows: any[], col: string) => {
      const m = new Map<string, string>();
      for (const r of rows) {
        const bid = String(r?.[col] || '').trim();
        if (r?.id && bid) m.set(String(r.id), bid);
      }
      return m;
    };

    return {
      paymentBankById: toMap(payRows, 'bank_account_id'),
      vendorPaymentBankById: toMap(vPayRows, 'bank_account_id'),
      vsiPaymentBankById: toMap(vsiPayRows, 'bank_account_id'),
      expenseBankById: toMap(expRows, 'bank_account_id'),
      assetPurchaseBankById: toMap(assetRows, 'payment_bank_account_id'),
      salesReturnBankById: toMap(srRows, 'bank_account_id'),
      purchaseReturnBankById: toMap(prRows, 'bank_account_id'),
      suspenseTransferBankById: toMap(suspTransferRows, 'bank_account_id')
    };
  }

  public async getBankRegister(
    pool: mysql.Pool,
    params: { bankAccountId?: string; startDate?: string; endDate?: string; search?: string; source?: string }
  ): Promise<any> {
    await this.ensureAccountingSchema(pool);

    const requestedBankId = String(params?.bankAccountId || 'ALL').trim() || 'ALL';
    const isAll = requestedBankId === 'ALL';
    const startDate = params?.startDate ? (toSqlDate(params.startDate) || undefined) : undefined;
    const endDate = params?.endDate ? (toSqlDate(params.endDate) || undefined) : undefined;
    const searchQ = String(params?.search || '').trim().toLowerCase();
    const sourceFilter = String(params?.source || '').trim().toUpperCase();

    const [
      [bankRows],
      [journalRows],
      [lineRows],
      [transferRows],
      sourceBankMaps
    ]: any = await Promise.all([
      pool.query('SELECT * FROM `solar_acc_bank_accounts` ORDER BY `is_primary` DESC, `account_type` ASC, `account_name` ASC'),
      pool.query("SELECT * FROM `solar_acc_journal_entries` WHERE `status` IN ('POSTED', 'REVERSED') ORDER BY `entry_date` ASC, `created_at` ASC"),
      pool.query(
        "SELECT l.* FROM `solar_acc_journal_lines` l INNER JOIN `solar_acc_journal_entries` j ON j.`id` = l.`journal_id` WHERE j.`status` IN ('POSTED', 'REVERSED') ORDER BY l.`line_order` ASC"
      ),
      pool.query('SELECT * FROM `solar_acc_bank_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC'),
      this.resolveBankRegisterMaps(pool)
    ]);

    const mappedBanks = (bankRows || []).map((b: any) => ({
      id: b.id,
      accountName: b.account_name,
      accountType: b.account_type,
      bankName: b.bank_name || '',
      accountNumber: b.account_number || '',
      ifscCode: b.ifsc_code || '',
      branch: b.branch || '',
      coaAccountId: b.coa_account_id || '',
      openingBalance: Number(b.opening_balance) || 0,
      currentBalance: Number(b.current_balance) || 0,
      isPrimary: Boolean(b.is_primary),
      isActive: b.is_active !== 0,
      createdAt: b.created_at,
      updatedAt: b.updated_at
    }));

    const bankById = new Map<string, any>(mappedBanks.map((b: any) => [b.id, b]));
    const targetBank = !isAll ? bankById.get(requestedBankId) || null : null;

    if (!isAll && !targetBank) {
      return {
        bankAccountId: requestedBankId,
        bankAccount: null,
        accountCount: 0,
        openingBalance: 0,
        openingOrientation: 'Dr',
        rows: [],
        totalDebit: 0,
        totalCredit: 0,
        closingBalance: 0,
        closingOrientation: 'Dr'
      };
    }

    const coaCounts = new Map<string, number>();
    const coaFirstBank = new Map<string, string>();
    const bankCoaSet = new Set<string>(['acc-1010', 'acc-1020']);
    for (const b of mappedBanks) {
      if (b.coaAccountId) {
        bankCoaSet.add(b.coaAccountId);
        coaCounts.set(b.coaAccountId, (coaCounts.get(b.coaAccountId) || 0) + 1);
        if (!coaFirstBank.has(b.coaAccountId)) coaFirstBank.set(b.coaAccountId, b.id);
      }
    }
    const coaToUniqueBankId = new Map<string, string>();
    for (const [coaId, cnt] of coaCounts.entries()) {
      if (cnt === 1 && coaFirstBank.has(coaId)) {
        coaToUniqueBankId.set(coaId, coaFirstBank.get(coaId)!);
      }
    }

    const transferById = new Map<string, any>((transferRows || []).map((t: any) => [t.id, t]));
    const journalById = new Map<string, any>();
    for (const e of journalRows || []) {
      journalById.set(e.id, e);
    }
    const linesByJournal = new Map<string, any[]>();
    for (const l of lineRows || []) {
      const arr = linesByJournal.get(l.journal_id) || [];
      arr.push(l);
      linesByJournal.set(l.journal_id, arr);
    }

    const resolveLineBankId = (je: any, line: any): string => {
      const explicit = String(line.bank_account_id || '').trim();
      if (explicit) return explicit;
      const refType = String(je.reference_type || '').trim().toUpperCase();
      const refId = String(je.reference_id || '').trim();

      if (refType === 'CUSTOMER_RECEIPT' && refId) {
        const bid = sourceBankMaps.paymentBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'VENDOR_PAYMENT' && refId) {
        const bid = sourceBankMaps.vendorPaymentBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'VENDOR_SALES_RECEIPT' && refId) {
        const bid = sourceBankMaps.vsiPaymentBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'EXPENSE_PAYMENT' && refId) {
        const bid = sourceBankMaps.expenseBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'ASSET_PURCHASE' && refId) {
        const bid = sourceBankMaps.assetPurchaseBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'SALES_RETURN_REFUND' && refId) {
        const bid = sourceBankMaps.salesReturnBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'PURCHASE_RETURN_REFUND' && refId) {
        const bid = sourceBankMaps.purchaseReturnBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'SUSPENSE_TRANSFER' && refId) {
        const bid = sourceBankMaps.suspenseTransferBankById.get(refId);
        if (bid) return bid;
      } else if (refType === 'CONTRA_TRANSFER' && refId) {
        const tr = transferById.get(refId);
        if (tr) return Number(line.debit || 0) > 0 ? String(tr.to_account_id || '') : String(tr.from_account_id || '');
      } else if (refType === 'REVERSAL' && refId) {
        const orig = journalById.get(refId);
        if (orig) {
          const origLines = linesByJournal.get(orig.id) || [];
          const matchOrig = origLines.find(
            (ol: any) =>
              ol.account_id === line.account_id &&
              Math.abs(round2(Number(ol.debit || 0)) - round2(Number(line.credit || 0))) < 0.01 &&
              Math.abs(round2(Number(ol.credit || 0)) - round2(Number(line.debit || 0))) < 0.01
          );
          if (matchOrig) {
            const origBank = resolveLineBankId(orig, matchOrig);
            if (origBank) return origBank;
          }
        }
      }

      if (coaToUniqueBankId.has(line.account_id)) {
        return coaToUniqueBankId.get(line.account_id)!;
      }
      return '';
    };

    const movements: Array<{
      lineId: string;
      journalId: string;
      entryNumber: string;
      entryDate: string;
      referenceType: string;
      referenceId: string;
      referenceNumber: string;
      reversedEntryId: string | null;
      narration: string;
      partyName: string;
      projectTitle: string;
      bankAccountId: string;
      bankAccountName: string;
      debit: number;
      credit: number;
    }> = [];

    const postedContraIds = new Set<string>();
    for (const je of journalRows || []) {
      const refType = String(je.reference_type || '').trim().toUpperCase();
      if (refType === 'CONTRA_TRANSFER' && je.reference_id) {
        postedContraIds.add(je.reference_id);
      }
      const entryDate = toSqlDate(je.entry_date) || '';
      for (const line of linesByJournal.get(je.id) || []) {
        const resolvedBankId = resolveLineBankId(je, line);
        const lineBank = resolvedBankId ? bankById.get(resolvedBankId) : undefined;
        const isCashBankCoa = bankCoaSet.has(line.account_id) || Boolean(lineBank && lineBank.coaAccountId === line.account_id);
        if (!isCashBankCoa) continue;

        if (isAll) {
          const belongsToRegisteredBank = Boolean(resolvedBankId && bankById.has(resolvedBankId));
          if (!belongsToRegisteredBank && !bankCoaSet.has(line.account_id)) continue;
        } else {
          if (!resolvedBankId || resolvedBankId !== targetBank.id) continue;
        }

        movements.push({
          lineId: line.id,
          journalId: je.id,
          entryNumber: je.entry_number,
          entryDate,
          referenceType: je.reference_type || '',
          referenceId: je.reference_id || '',
          referenceNumber: je.reference_number || '',
          reversedEntryId: je.reversed_entry_id || null,
          narration: line.description || je.narration || '',
          partyName: line.party_name || '',
          projectTitle: line.project_title || '',
          bankAccountId: resolvedBankId,
          bankAccountName: lineBank?.accountName || '',
          debit: round2(Number(line.debit || 0)),
          credit: round2(Number(line.credit || 0))
        });
      }
    }

    for (const tr of transferRows || []) {
      if (!tr || postedContraIds.has(tr.id)) continue;
      if (tr.journal_entry_id && journalById.has(tr.journal_entry_id)) continue;
      const amt = round2(Number(tr.amount || 0));
      if (amt <= 0) continue;

      const fromBank = bankById.get(tr.from_account_id);
      const toBank = bankById.get(tr.to_account_id);
      const fromName = fromBank?.accountName || tr.from_account_id;
      const toName = toBank?.accountName || tr.to_account_id;
      const trDate = toSqlDate(tr.transfer_date) || '';

      if ((isAll && Boolean(fromBank)) || (!isAll && tr.from_account_id === targetBank.id)) {
        movements.push({
          lineId: `xfer-out-${tr.id}`,
          journalId: tr.journal_entry_id || '',
          entryNumber: tr.transfer_number,
          entryDate: trDate,
          referenceType: 'CONTRA_TRANSFER',
          referenceId: tr.id,
          referenceNumber: tr.transfer_number,
          reversedEntryId: null,
          narration: `Contra Transfer Out → ${toName}${tr.notes ? ` (${tr.notes})` : ''}`,
          partyName: toName,
          projectTitle: '',
          bankAccountId: tr.from_account_id,
          bankAccountName: fromName,
          debit: 0,
          credit: amt
        });
      }

      if ((isAll && Boolean(toBank)) || (!isAll && tr.to_account_id === targetBank.id)) {
        movements.push({
          lineId: `xfer-in-${tr.id}`,
          journalId: tr.journal_entry_id || '',
          entryNumber: tr.transfer_number,
          entryDate: trDate,
          referenceType: 'CONTRA_TRANSFER',
          referenceId: tr.id,
          referenceNumber: tr.transfer_number,
          reversedEntryId: null,
          narration: `Contra Transfer In ← ${fromName}${tr.notes ? ` (${tr.notes})` : ''}`,
          partyName: fromName,
          projectTitle: '',
          bankAccountId: tr.to_account_id,
          bankAccountName: toName,
          debit: amt,
          credit: 0
        });
      }
    }

    movements.sort(
      (a, b) =>
        a.entryDate.localeCompare(b.entryDate) ||
        a.entryNumber.localeCompare(b.entryNumber) ||
        a.lineId.localeCompare(b.lineId)
    );

    let signedOpening = isAll
      ? round2(mappedBanks.reduce((s: number, b: any) => s + Number(b.openingBalance || 0), 0))
      : round2(Number(targetBank.openingBalance || 0));
    let runningSigned = signedOpening;
    let runningInitialized = false;
    const allRows: any[] = [];
    let totalDebit = 0;
    let totalCredit = 0;

    for (const m of movements) {
      const delta = round2(m.debit - m.credit);
      if (startDate && m.entryDate < startDate) {
        signedOpening = round2(signedOpening + delta);
        runningSigned = signedOpening;
        continue;
      }
      if (endDate && m.entryDate > endDate) {
        continue;
      }
      if (!runningInitialized) {
        runningSigned = signedOpening;
        runningInitialized = true;
      }
      totalDebit = round2(totalDebit + m.debit);
      totalCredit = round2(totalCredit + m.credit);
      const nextSigned = round2(runningSigned + delta);
      runningSigned = nextSigned;

      allRows.push({
        lineId: m.lineId,
        journalId: m.journalId,
        entryNumber: m.entryNumber,
        entryDate: m.entryDate,
        referenceType: m.referenceType,
        referenceId: m.referenceId,
        referenceNumber: m.referenceNumber,
        reversedEntryId: m.reversedEntryId,
        narration: m.narration,
        partyName: m.partyName,
        projectTitle: m.projectTitle,
        bankAccountId: m.bankAccountId,
        bankAccountName: m.bankAccountName,
        debit: m.debit,
        credit: m.credit,
        runningBalance: Math.abs(nextSigned),
        balanceOrientation: nextSigned >= 0 ? 'Dr' : 'Cr'
      });
    }

    const closingSigned = allRows.length > 0 ? runningSigned : signedOpening;

    const filteredRows = allRows.filter((r: any) => {
      if (sourceFilter && sourceFilter !== 'ALL' && String(r.referenceType || '').toUpperCase() !== sourceFilter) {
        return false;
      }
      if (searchQ) {
        const hay = `${r.entryNumber} ${r.narration} ${r.partyName} ${r.projectTitle} ${r.referenceNumber} ${r.bankAccountName}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    return {
      bankAccountId: isAll ? 'ALL' : targetBank.id,
      bankAccount: targetBank,
      accountCount: isAll ? mappedBanks.length : 1,
      openingBalance: Math.abs(signedOpening),
      openingOrientation: signedOpening >= 0 ? 'Dr' : 'Cr',
      rows: filteredRows,
      totalDebit,
      totalCredit,
      closingBalance: Math.abs(closingSigned),
      closingOrientation: closingSigned >= 0 ? 'Dr' : 'Cr'
    };
  }

  public async saveAccount(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const code = String(data.code || '').trim();
    const name = String(data.name || '').trim();
    const accountType = String(data.accountType || '').trim().toUpperCase();
    if (!code || !name || !accountType) {
      throw createHttpError('Account code, name, and valid account type are required.', 400);
    }

    const builtinTypes = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];
    if (!builtinTypes.includes(accountType)) {
      const [optRows]: any = await pool.query(
        "SELECT `id` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1",
        [accountType]
      );
      if (!optRows?.length) {
        throw createHttpError(`Account type "${accountType}" is not registered or active.`, 400);
      }
    }

    const id = data.id || `acc-${code}-${Date.now()}`;
    const [dup]: any = await pool.query('SELECT `id` FROM `solar_acc_accounts` WHERE `code` = ? AND `id` <> ? LIMIT 1', [code, id]);
    if (dup?.length > 0) {
      throw createHttpError(`Account code "${code}" is already in use.`, 409);
    }

    // Enforce Overdraft classification: never allow Overdraft / OD accounts under ASSET or non-LIABILITY groups
    const resolvedClass = await this.resolveAccountBaseGroup(pool, accountType);
    const [linkedBankRows]: any = await pool.query(
      'SELECT `id`, `account_name`, `account_type` FROM `solar_acc_bank_accounts` WHERE `coa_account_id` = ?',
      [id]
    );
    let linkedToOverdraftBank = false;
    for (const lb of linkedBankRows || []) {
      if ((await this.getRegisterBaseBehavior(pool, lb.account_type)) === 'OVERDRAFT') {
        linkedToOverdraftBank = true;
        break;
      }
    }
    const isOdAccount =
      id === 'acc-2050' ||
      linkedToOverdraftBank ||
      isOverdraftTextPattern(name) ||
      isOverdraftCodePattern(accountType);

    if (isOdAccount && resolvedClass.baseGroup !== 'LIABILITY') {
      throw createHttpError(
        'Overdraft / OD accounts must be classified under Liabilities → Loans & Borrowings (Credit normal balance) and cannot be saved under Assets.',
        400
      );
    }
    const normalizedSubType =
      isOdAccount && !String(data.subType || '').trim()
        ? 'Loans & Borrowings'
        : isOdAccount && ['bank', 'cash', 'current asset', 'fixed asset'].includes(String(data.subType || '').trim().toLowerCase())
          ? 'Loans & Borrowings'
          : String(data.subType || '');

    const opening = round2(data.openingBalance || 0);
    await pool.query(
      `INSERT INTO \`solar_acc_accounts\` (\`id\`, \`code\`, \`name\`, \`account_type\`, \`sub_type\`, \`parent_id\`, \`description\`, \`opening_balance\`, \`current_balance\`, \`is_system\`, \`is_active\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`code\` = VALUES(\`code\`),
         \`name\` = VALUES(\`name\`),
         \`account_type\` = VALUES(\`account_type\`),
         \`sub_type\` = VALUES(\`sub_type\`),
         \`parent_id\` = VALUES(\`parent_id\`),
         \`description\` = VALUES(\`description\`),
         \`opening_balance\` = VALUES(\`opening_balance\`),
         \`is_active\` = VALUES(\`is_active\`)`,
      [
        id,
        code,
        name,
        accountType,
        normalizedSubType,
        data.parentId || null,
        data.description || '',
        opening,
        opening,
        data.isSystem ? 1 : 0,
        data.isActive === false ? 0 : 1
      ]
    );
    await this.recalculateAccountBalances(pool);
    await this.logAudit(pool, actor, 'ACCOUNTS', data.id ? 'UPDATE_ACCOUNT' : 'CREATE_ACCOUNT', id, code, `${data.id ? 'Updated' : 'Created'} ledger account ${code} - ${name}`);
    const [rows]: any = await pool.query('SELECT * FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1', [id]);
    return rows?.[0];
  }

  public async deleteAccount(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1', [id]);
    const acc = rows?.[0];
    if (!acc) throw new Error('Account not found.');
    if (acc.is_system) throw new Error('System control accounts cannot be deleted. You can deactivate non-core accounts instead.');
    const [used]: any = await pool.query('SELECT COUNT(*) AS cnt FROM `solar_acc_journal_lines` WHERE `account_id` = ?', [id]);
    if (Number(used?.[0]?.cnt || 0) > 0) {
      throw new Error('Cannot delete an account with posted journal transactions. Mark it inactive instead.');
    }
    await pool.query('DELETE FROM `solar_acc_accounts` WHERE `id` = ?', [id]);
    await this.logAudit(pool, actor, 'ACCOUNTS', 'DELETE_ACCOUNT', id, acc.code, `Deleted account ${acc.code} - ${acc.name}`);
  }

  public async saveJournalEntry(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const status: 'DRAFT' | 'POSTED' = data.status === 'POSTED' ? 'POSTED' : 'DRAFT';
      const entryDate = toSqlDate(data.entryDate) || todaySql();
      if (status === 'POSTED') {
        await this.assertNotLockedDate(conn, entryDate);
      }

      const lines = Array.isArray(data.lines) ? data.lines : [];
      const cleanLines = lines.filter((l: any) => l.accountId && (round2(l.debit) > 0 || round2(l.credit) > 0));
      if (cleanLines.length < 2) {
        throw new Error('Journal entry requires at least 2 lines.');
      }
      let totalDebit = 0;
      let totalCredit = 0;
      for (const l of cleanLines) {
        const d = round2(l.debit);
        const c = round2(l.credit);
        if (d < 0 || c < 0) throw new Error('Amounts must be non-negative.');
        if (d > 0 && c > 0) throw new Error('Each line can only have a Debit OR a Credit.');
        totalDebit = round2(totalDebit + d);
        totalCredit = round2(totalCredit + c);
      }
      if (status === 'POSTED' && Math.abs(totalDebit - totalCredit) >= 0.01) {
        throw new Error(`Journal is out of balance: Debit ₹${totalDebit.toFixed(2)} vs Credit ₹${totalCredit.toFixed(2)}.`);
      }

      if (data.id) {
        const [existing]: any = await conn.query('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1', [data.id]);
        if (existing?.[0] && existing[0].status !== 'DRAFT') {
          throw new Error('Posted or reversed journal entries are immutable. Use Reverse Journal Entry to correct.');
        }
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [data.id]);
      }

      const id = await this.insertAndPostJournalTx(
        conn,
        {
          entryNumber: data.entryNumber,
          entryDate,
          referenceType: data.referenceType || 'MANUAL',
          referenceId: data.referenceId || '',
          referenceNumber: data.referenceNumber || '',
          narration: data.narration || 'Manual Journal Voucher',
          status,
          lines: cleanLines
        },
        actor
      );

      await this.logAudit(
        conn,
        actor,
        'LEDGER',
        status === 'POSTED' ? 'POST_JOURNAL' : 'SAVE_DRAFT_JOURNAL',
        id,
        data.entryNumber || id,
        `${status === 'POSTED' ? 'Posted' : 'Saved draft'} journal voucher (₹${totalDebit.toFixed(2)}): ${data.narration || ''}`
      );
      await conn.commit();
      return { id, status, totalDebit, totalCredit };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async postJournalEntry(pool: mysql.Pool, id: string, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1', [id]);
      const je = rows?.[0];
      if (!je) throw new Error('Journal entry not found.');
      if (je.status !== 'DRAFT') throw new Error(`Only DRAFT entries can be posted (current: ${je.status}).`);
      await this.assertNotLockedDate(conn, toSqlDate(je.entry_date) || todaySql());

      const [lines]: any = await conn.query('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [id]);
      if (!lines || lines.length < 2) throw new Error('Journal entry must have at least 2 lines.');
      let td = 0;
      let tc = 0;
      for (const l of lines) {
        td = round2(td + Number(l.debit || 0));
        tc = round2(tc + Number(l.credit || 0));
      }
      if (Math.abs(td - tc) >= 0.01) {
        throw new Error(`Cannot post unbalanced journal (Debit ${td} != Credit ${tc}).`);
      }

      await conn.query(
        'UPDATE `solar_acc_journal_entries` SET `status` = ?, `total_debit` = ?, `total_credit` = ?, `posted_by` = ?, `posted_at` = ? WHERE `id` = ?',
        ['POSTED', td, tc, String(actor?.name || 'Admin'), new Date().toISOString(), id]
      );
      await this.recalculateAccountBalances(conn);
      await this.logAudit(conn, actor, 'LEDGER', 'POST_JOURNAL', id, je.entry_number, `Posted journal ${je.entry_number} (₹${td.toFixed(2)})`);
      await conn.commit();
      return { id, status: 'POSTED' };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async reverseJournalEntry(pool: mysql.Pool, id: string, actor: any, reason?: string): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query(
        'SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1 FOR UPDATE',
        [id]
      );
      const je = rows?.[0];
      if (!je) {
        const err: any = new Error('Journal entry not found.');
        err.statusCode = 404;
        throw err;
      }
      if (je.status === 'REVERSED' || Boolean(je.reversed_entry_id)) {
        const err: any = new Error('This journal entry has already been reversed and cannot be reversed again.');
        err.statusCode = 409;
        throw err;
      }
      if (String(je.reference_type || '').toUpperCase() === 'REVERSAL') {
        const err: any = new Error('A reversal journal voucher cannot itself be reversed. Post a new correcting journal entry instead.');
        err.statusCode = 409;
        throw err;
      }
      if (je.status !== 'POSTED') {
        const err: any = new Error('Only POSTED journal entries can be reversed.');
        err.statusCode = 400;
        throw err;
      }

      const [existingReversal]: any = await conn.query(
        "SELECT `id`, `entry_number` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'REVERSAL' AND `reference_id` = ? LIMIT 1 FOR UPDATE",
        [id]
      );
      if (existingReversal?.[0]) {
        const err: any = new Error(
          `This journal entry has already been reversed by voucher ${existingReversal[0].entry_number || existingReversal[0].id}.`
        );
        err.statusCode = 409;
        throw err;
      }

      const revDate = todaySql();
      await this.assertNotLockedDate(conn, revDate);

      const [lines]: any = await conn.query('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? ORDER BY `line_order` ASC', [id]);
      const reversedLines = (lines || []).map((l: any) => ({
        accountId: l.account_id,
        description: `Reversal of ${je.entry_number}: ${l.description || ''}`,
        projectId: l.project_id || '',
        projectTitle: l.project_title || '',
        partyType: l.party_type || 'NONE',
        partyId: l.party_id || '',
        partyName: l.party_name || '',
        bankAccountId: l.bank_account_id || '',
        debit: Number(l.credit) || 0,
        credit: Number(l.debit) || 0
      }));

      const revId = await this.insertAndPostJournalTx(
        conn,
        {
          entryNumber: `REV-${je.entry_number}-${Math.floor(10 + Math.random() * 89)}`,
          entryDate: revDate,
          referenceType: 'REVERSAL',
          referenceId: id,
          referenceNumber: je.entry_number,
          narration: `Reversal of ${je.entry_number}${reason ? ` (${reason})` : ''}: ${je.narration}`,
          status: 'POSTED',
          lines: reversedLines
        },
        actor
      );

      const [updRes]: any = await conn.query(
        "UPDATE `solar_acc_journal_entries` SET `status` = 'REVERSED', `reversed_entry_id` = ? WHERE `id` = ? AND `status` = 'POSTED' AND (`reversed_entry_id` IS NULL OR `reversed_entry_id` = '')",
        [revId, id]
      );
      if (!updRes || updRes.affectedRows !== 1) {
        const err: any = new Error('This journal entry has already been reversed and cannot be reversed again.');
        err.statusCode = 409;
        throw err;
      }

      await this.recalculateAccountBalances(conn);
      await this.logAudit(conn, actor, 'LEDGER', 'REVERSE_JOURNAL', id, je.entry_number, `Reversed journal ${je.entry_number} via ${revId}`);
      await conn.commit();
      return { originalId: id, reversalJournalId: revId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteJournalEntry(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1', [id]);
    const je = rows?.[0];
    if (!je) throw new Error('Journal entry not found.');
    if (je.status !== 'DRAFT') {
      throw new Error('Posted or reversed journal entries cannot be deleted for audit compliance. Use Reverse instead.');
    }
    await pool.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [id]);
    await this.logAudit(pool, actor, 'LEDGER', 'DELETE_DRAFT_JOURNAL', id, je.entry_number, `Deleted draft journal ${je.entry_number}`);
  }

  public async recordCustomerReceipt(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(data.amount || 0);
    if (amount <= 0) throw new Error('Receipt amount must be greater than zero.');

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const paidDate = toSqlDate(data.paidDate || data.receiptDate) || todaySql();
      const dueDate = toSqlDate(data.dueDate) || paidDate;
      const status = data.status === 'PENDING' ? 'PENDING' : 'PAID';

      const id = data.id || `pay-${Date.now()}-${randHex(3)}`;
      const [existingRows]: any = await conn.query('SELECT * FROM `solar_payments` WHERE `id` = ? LIMIT 1', [id]);
      const existing = existingRows?.[0];

      // Reverse prior financial impact if editing an existing receipt
      if (existing) {
        if (existing.status === 'PAID') {
          const oldDate = toSqlDate(existing.paid_date || existing.due_date) || todaySql();
          await this.assertNotLockedDate(conn, oldDate);
          const oldAmount = round2(Number(existing.amount || 0));
          if (existing.bank_account_id) {
            await conn.query(
              'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
              [oldAmount, existing.bank_account_id]
            );
          }
          if (existing.invoice_id) {
            const [oldInvRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1', [existing.invoice_id]);
            const oldInv = oldInvRows?.[0];
            if (oldInv) {
              const revPaid = round2(Math.max(0, Number(oldInv.paid_amount || 0) - oldAmount));
              const total = round2(Number(oldInv.total_amount || 0));
              const returned = round2(Number(oldInv.returned_amount || 0));
              const refunded = round2(Number(oldInv.refunded_amount || 0));
              const netPaid = round2(Math.max(0, revPaid - refunded));
              const revBal = round2(Math.max(0, total - returned - netPaid));
              const revStatus = revBal <= 0.01 ? 'PAID' : (netPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
              await conn.query(
                'UPDATE `solar_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
                [revPaid, revBal, revStatus, oldInv.id]
              );
            }
          }
          if (existing.journal_entry_id) {
            await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [existing.journal_entry_id]);
            await this.recalculateAccountBalances(conn);
          }
        }
      }

      if (status === 'PAID') {
        await this.assertNotLockedDate(conn, paidDate);
      }

      const receiptNumber = data.receiptNumber || existing?.receipt_number || `RCPT-${paidDate.slice(0, 4)}-${randDigits(4)}`;

      let resolvedBankId = '';
      let bankCoaId = String(data.paymentMode || '').toLowerCase().includes('cash')
        ? (settings.default_cash_account_id || 'acc-1010')
        : (settings.default_bank_account_id || 'acc-1020');

      if (status === 'PAID') {
        const candidateBankId = await this.resolveDefaultActiveBankAccountIdTx(conn, data.bankAccountId, data.paymentMode);
        if (candidateBankId) {
          const resolved = await this.resolveBankAccountTx(conn, candidateBankId, settings, data.paymentMode);
          resolvedBankId = resolved.bank.id;
          bankCoaId = resolved.coaId;
        }
      }

      let invoiceNumber = data.invoiceNumber || '';
      let customerId = data.customerId || '';
      let customerName = data.customerName || 'Solar Customer';
      let projectId = data.projectId || '';

      if (data.invoiceId) {
        const [invRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE', [data.invoiceId]);
        const inv = invRows?.[0];
        if (!inv) {
          throw new Error('Selected sales invoice was not found.');
        }
        const invStat = String(inv.payment_status || 'ISSUED').toUpperCase();
        if (invStat === 'DRAFT' || invStat === 'CANCELLED') {
          throw new Error(`Cannot record customer receipt against a ${invStat} invoice.`);
        }
        invoiceNumber = inv.invoice_number;
        customerId = customerId || inv.customer_id;
        customerName = customerName === 'Solar Customer' ? inv.customer_name : customerName;
        projectId = projectId || inv.project_id;
        if (status === 'PAID') {
          const total = round2(Number(inv.total_amount || 0));
          const returned = round2(Number(inv.returned_amount || 0));
          const refunded = round2(Number(inv.refunded_amount || 0));
          const curPaid = round2(Number(inv.paid_amount || 0));
          const curNetPaid = round2(Math.max(0, curPaid - refunded));
          const remaining = round2(Math.max(0, total - returned - curNetPaid));
          if (amount > remaining + 0.01) {
            throw new Error(`Receipt amount (₹${amount.toFixed(2)}) exceeds remaining invoice balance due (₹${remaining.toFixed(2)}).`);
          }
          await this.ensureSalesInvoiceJournalTx(conn, inv, settings, actor);
          const newPaid = round2(curPaid + amount);
          const netPaid = round2(Math.max(0, newPaid - refunded));
          const newBal = round2(Math.max(0, total - returned - netPaid));
          const newInvStatus = newBal <= 0.01 && total > 0 ? 'PAID' : 'PARTIAL';
          await conn.query(
            'UPDATE `solar_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = COALESCE(NULLIF(?, \'\'), `bank_account_id`) WHERE `id` = ?',
            [newPaid, newBal, newInvStatus, resolvedBankId, inv.id]
          );
        }
      }

      let journalEntryId = '';
      if (status === 'PAID') {
        if (resolvedBankId) {
          await conn.query(
            'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
            [amount, resolvedBankId]
          );
        }
        journalEntryId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: paidDate,
            referenceType: 'CUSTOMER_RECEIPT',
            referenceId: id,
            referenceNumber: receiptNumber,
            narration: `Customer receipt ${receiptNumber} from ${customerName}${invoiceNumber ? ` against Invoice ${invoiceNumber}` : ''}`,
            status: 'POSTED',
            lines: [
              {
                accountId: bankCoaId,
                description: `${data.paymentMode || 'Bank Receipt'} (${data.transactionReference || receiptNumber})`,
                projectId,
                partyType: 'CUSTOMER',
                partyId: customerId,
                partyName: customerName,
                bankAccountId: resolvedBankId,
                debit: amount,
                credit: 0
              },
              {
                accountId: settings.default_ar_account_id || 'acc-1100',
                description: `Receivable settlement - ${customerName}`,
                projectId,
                partyType: 'CUSTOMER',
                partyId: customerId,
                partyName: customerName,
                debit: 0,
                credit: amount
              }
            ]
          },
          actor
        );
      }

      await conn.query(
        `INSERT INTO \`solar_payments\`
         (\`id\`, \`receipt_number\`, \`project_id\`, \`customer_id\`, \`customer_name\`, \`milestone\`, \`amount\`, \`status\`, \`due_date\`, \`paid_date\`, \`payment_mode\`, \`transaction_reference\`, \`notes\`, \`invoice_id\`, \`invoice_number\`, \`bank_account_id\`, \`journal_entry_id\`, \`tally_sync_status\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT SYNCED')
         ON DUPLICATE KEY UPDATE
           \`project_id\` = VALUES(\`project_id\`), \`customer_id\` = VALUES(\`customer_id\`), \`customer_name\` = VALUES(\`customer_name\`),
           \`milestone\` = VALUES(\`milestone\`), \`amount\` = VALUES(\`amount\`), \`status\` = VALUES(\`status\`),
           \`due_date\` = VALUES(\`due_date\`), \`paid_date\` = VALUES(\`paid_date\`), \`payment_mode\` = VALUES(\`payment_mode\`),
           \`transaction_reference\` = VALUES(\`transaction_reference\`), \`notes\` = VALUES(\`notes\`),
           \`invoice_id\` = VALUES(\`invoice_id\`), \`invoice_number\` = VALUES(\`invoice_number\`),
           \`bank_account_id\` = VALUES(\`bank_account_id\`), \`journal_entry_id\` = VALUES(\`journal_entry_id\`)`,
        [
          id,
          receiptNumber,
          projectId,
          customerId,
          customerName,
          data.milestone || (invoiceNumber ? `Against ${invoiceNumber}` : 'Project Milestone'),
          amount,
          status,
          dueDate,
          status === 'PAID' ? paidDate : null,
          data.paymentMode || 'Bank NEFT/RTGS',
          data.transactionReference || '',
          data.notes || '',
          data.invoiceId || '',
          invoiceNumber,
          resolvedBankId || data.bankAccountId || '',
          journalEntryId
        ]
      );

      await this.logAudit(
        conn,
        actor,
        'CUSTOMER_PAYMENTS',
        existing ? 'UPDATE_RECEIPT' : 'RECORD_RECEIPT',
        id,
        receiptNumber,
        `${existing ? 'Updated' : 'Recorded'} receipt ${receiptNumber} from ${customerName} for ₹${amount.toFixed(2)}`
      );

      if (projectId) {
        await conn.query('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?', [projectId]).catch(() => {});
      }

      await conn.commit();
      return { id, receiptNumber, amount, status, journalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteCustomerReceipt(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_payments` WHERE `id` = ? LIMIT 1', [id]);
      const receipt = rows?.[0];
      if (!receipt) throw new Error('Customer receipt not found.');

      if (receipt.status === 'PAID') {
        const payDate = toSqlDate(receipt.paid_date || receipt.due_date) || todaySql();
        await this.assertNotLockedDate(conn, payDate);

        const amt = round2(Number(receipt.amount || 0));
        if (receipt.bank_account_id) {
          await conn.query(
            'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
            [amt, receipt.bank_account_id]
          );
        }
        if (receipt.invoice_id) {
          const [invRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1', [receipt.invoice_id]);
          const inv = invRows?.[0];
          if (inv) {
            const newPaid = round2(Math.max(0, Number(inv.paid_amount || 0) - amt));
            const total = round2(Number(inv.total_amount || 0));
            const returned = round2(Number(inv.returned_amount || 0));
            const refunded = round2(Number(inv.refunded_amount || 0));
            const netPaid = round2(Math.max(0, newPaid - refunded));
            const newBal = round2(Math.max(0, total - returned - netPaid));
            const newStatus = newBal <= 0.01 ? 'PAID' : (netPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
            await conn.query(
              'UPDATE `solar_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
              [newPaid, newBal, newStatus, inv.id]
            );
          }
        }
        if (receipt.journal_entry_id) {
          await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [receipt.journal_entry_id]);
          await this.recalculateAccountBalances(conn);
        }
      }

      await conn.query('DELETE FROM `solar_payments` WHERE `id` = ?', [id]);
      await this.logAudit(
        conn,
        actor,
        'CUSTOMER_PAYMENTS',
        'DELETE_RECEIPT',
        id,
        receipt.receipt_number || id,
        `Deleted customer receipt ${receipt.receipt_number || id} (${receipt.customer_name}) for ₹${Number(receipt.amount || 0).toFixed(2)}`
      );
      if (receipt.project_id) {
        await conn.query('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?', [receipt.project_id]).catch(() => {});
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async saveVendorBill(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const id = data.id || `vbill-${Date.now()}-${randHex(3)}`;
      const billDate = toSqlDate(data.billDate) || todaySql();
      const dueDate = toSqlDate(data.dueDate) || billDate;

      const items = Array.isArray(data.items) ? data.items : [];
      let subtotal = round2(data.subtotal || 0);
      let gstAmount = round2(data.gstAmount || 0);
      if (items.length > 0) {
        subtotal = round2(items.reduce((s: number, it: any) => s + Number(it.taxableAmount ?? (Number(it.quantity || 1) * Number(it.rate || 0))), 0));
        gstAmount = round2(items.reduce((s: number, it: any) => s + Number(it.gstAmount ?? (Number(it.taxableAmount || 0) * Number(it.gstRate || 0)) / 100), 0));
      }
      const cgstAmount = round2(data.cgstAmount ?? (data.igstAmount > 0 ? 0 : gstAmount / 2));
      const sgstAmount = round2(data.sgstAmount ?? (data.igstAmount > 0 ? 0 : gstAmount / 2));
      const igstAmount = round2(data.igstAmount ?? 0);
      const totalGst = round2(cgstAmount + sgstAmount + igstAmount) || gstAmount;
      const totalAmount = round2(subtotal + totalGst);
      if (totalAmount <= 0) throw new Error('Vendor bill total amount must be greater than zero.');

      const tdsRate = round2(data.tdsRate || 0);
      const tdsAmount = round2(data.tdsAmount ?? (subtotal * tdsRate) / 100);
      const status = data.status === 'DRAFT' ? 'DRAFT' : 'OPEN';
      const expenseAccId = data.expenseAccountId || settings.default_cogs_account_id || 'acc-5010';
      const itcEligible = data.itcEligible !== false;

      const [existingRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1', [id]);
      const existing = existingRows?.[0];
      const billNumber = String(data.billNumber || existing?.bill_number || `${settings.bill_prefix || 'BILL-'}${billDate.slice(0, 4)}-${randDigits(4)}`).trim();

      if (existing) {
        if (Number(existing.paid_amount || 0) > 0) {
          throw new Error('Vendor bills with recorded payments cannot be edited. Reverse the vendor payment first.');
        }
        if (Number(existing.returned_amount || 0) > 0) {
          throw new Error('Vendor bills with recorded purchase returns cannot be edited. Reverse the purchase return first.');
        }
        const [vpCnt]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `solar_acc_vendor_payments` WHERE `bill_id` = ?', [id]);
        if (Number(vpCnt?.[0]?.cnt || 0) > 0) {
          throw new Error('Vendor bills with payment history cannot be edited.');
        }
        const [prCnt]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `solar_purchase_returns` WHERE `vendor_bill_id` = ?', [id]).catch(() => [[{ cnt: 0 }]]);
        if (Number(prCnt?.[0]?.cnt || 0) > 0) {
          throw new Error('Vendor bills referenced by purchase returns cannot be edited.');
        }
        if (existing.journal_entry_id) {
          const oldBillDate = toSqlDate(existing.bill_date) || todaySql();
          await this.assertNotLockedDate(conn, oldBillDate);
          await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [existing.journal_entry_id]);
          await this.recalculateAccountBalances(conn);
        }
      }

      let journalEntryId = '';
      if (status !== 'DRAFT') {
        await this.assertNotLockedDate(conn, billDate);
        const jLines: any[] = [];
        if (itcEligible && totalGst > 0) {
          jLines.push({
            accountId: expenseAccId,
            description: `Vendor Bill ${billNumber} (${data.category || 'Material Purchase'})`,
            projectId: data.projectId || '',
            projectTitle: data.projectTitle || '',
            partyType: 'VENDOR',
            partyId: data.vendorId,
            partyName: data.vendorName,
            debit: subtotal,
            credit: 0
          });
          jLines.push({
            accountId: settings.default_input_gst_account_id || 'acc-1150',
            description: `Input GST ITC - Bill ${billNumber}`,
            projectId: data.projectId || '',
            projectTitle: data.projectTitle || '',
            partyType: 'VENDOR',
            partyId: data.vendorId,
            partyName: data.vendorName,
            debit: totalGst,
            credit: 0
          });
        } else {
          jLines.push({
            accountId: expenseAccId,
            description: `Vendor Bill ${billNumber} (incl. GST)`,
            projectId: data.projectId || '',
            projectTitle: data.projectTitle || '',
            partyType: 'VENDOR',
            partyId: data.vendorId,
            partyName: data.vendorName,
            debit: totalAmount,
            credit: 0
          });
        }
        jLines.push({
          accountId: settings.default_ap_account_id || 'acc-2010',
          description: `Payable to ${data.vendorName} - Bill ${billNumber}`,
          projectId: data.projectId || '',
          projectTitle: data.projectTitle || '',
          partyType: 'VENDOR',
          partyId: data.vendorId,
          partyName: data.vendorName,
          debit: 0,
          credit: totalAmount
        });

        journalEntryId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: billDate,
            referenceType: 'VENDOR_BILL',
            referenceId: id,
            referenceNumber: billNumber,
            narration: `Vendor Bill ${billNumber} from ${data.vendorName}${data.poNumber ? ` (PO ${data.poNumber})` : ''}`,
            status: 'POSTED',
            lines: jLines
          },
          actor
        );
      }

      const paidAmount = 0;
      const balanceAmount = round2(totalAmount);

      await conn.query(
        `INSERT INTO \`solar_acc_vendor_bills\`
         (\`id\`, \`bill_number\`, \`vendor_id\`, \`vendor_name\`, \`vendor_gst\`, \`po_id\`, \`po_number\`, \`project_id\`, \`project_title\`, \`bill_date\`, \`due_date\`, \`category\`, \`subtotal\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`gst_amount\`, \`tds_section\`, \`tds_rate\`, \`tds_amount\`, \`total_amount\`, \`paid_amount\`, \`balance_amount\`, \`itc_eligible\`, \`status\`, \`expense_account_id\`, \`journal_entry_id\`, \`notes\`, \`items_json\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           \`bill_number\` = VALUES(\`bill_number\`), \`vendor_id\` = VALUES(\`vendor_id\`), \`vendor_name\` = VALUES(\`vendor_name\`), \`vendor_gst\` = VALUES(\`vendor_gst\`),
           \`po_id\` = VALUES(\`po_id\`), \`po_number\` = VALUES(\`po_number\`), \`project_id\` = VALUES(\`project_id\`), \`project_title\` = VALUES(\`project_title\`),
           \`bill_date\` = VALUES(\`bill_date\`), \`due_date\` = VALUES(\`due_date\`), \`category\` = VALUES(\`category\`),
           \`subtotal\` = VALUES(\`subtotal\`), \`cgst_amount\` = VALUES(\`cgst_amount\`), \`sgst_amount\` = VALUES(\`sgst_amount\`), \`igst_amount\` = VALUES(\`igst_amount\`), \`gst_amount\` = VALUES(\`gst_amount\`),
           \`tds_section\` = VALUES(\`tds_section\`), \`tds_rate\` = VALUES(\`tds_rate\`), \`tds_amount\` = VALUES(\`tds_amount\`),
           \`total_amount\` = VALUES(\`total_amount\`), \`balance_amount\` = VALUES(\`balance_amount\`), \`itc_eligible\` = VALUES(\`itc_eligible\`),
           \`status\` = VALUES(\`status\`), \`expense_account_id\` = VALUES(\`expense_account_id\`), \`journal_entry_id\` = VALUES(\`journal_entry_id\`),
           \`notes\` = VALUES(\`notes\`), \`items_json\` = VALUES(\`items_json\`)`,
        [
          id, billNumber, data.vendorId || '', data.vendorName || 'Vendor', data.vendorGst || '',
          data.poId || '', data.poNumber || '', data.projectId || '', data.projectTitle || '',
          billDate, dueDate, data.category || 'Material Purchase',
          subtotal, cgstAmount, sgstAmount, igstAmount, totalGst,
          data.tdsSection || '', tdsRate, tdsAmount, totalAmount, paidAmount, balanceAmount,
          itcEligible ? 1 : 0, status, expenseAccId, journalEntryId, data.notes || '', JSON.stringify(items),
          String(actor?.name || 'Admin')
        ]
      );

      await this.logAudit(conn, actor, 'VENDOR_PAYMENTS', existing ? 'UPDATE_VENDOR_BILL' : 'SAVE_VENDOR_BILL', id, billNumber, `${existing ? 'Updated' : 'Saved'} Vendor Bill ${billNumber} (${data.vendorName}) for ₹${totalAmount.toFixed(2)}`);
      await conn.commit();
      return { id, billNumber, totalAmount, balanceAmount, status, journalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteVendorBill(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1', [id]);
      const bill = rows?.[0];
      if (!bill) throw new Error('Vendor bill not found.');
      if (Number(bill.paid_amount || 0) > 0) {
        throw new Error('Cannot delete a vendor bill with payments recorded. Reverse vendor payments first.');
      }
      if (Number(bill.returned_amount || 0) > 0) {
        throw new Error('Cannot delete a vendor bill with purchase returns recorded. Reverse purchase returns first.');
      }
      const [vpCnt]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `solar_acc_vendor_payments` WHERE `bill_id` = ?', [id]);
      if (Number(vpCnt?.[0]?.cnt || 0) > 0) {
        throw new Error('Cannot delete a vendor bill referenced by vendor payments.');
      }
      const [prCnt]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `solar_purchase_returns` WHERE `vendor_bill_id` = ?', [id]).catch(() => [[{ cnt: 0 }]]);
      if (Number(prCnt?.[0]?.cnt || 0) > 0) {
        throw new Error('Cannot delete a vendor bill referenced by purchase returns.');
      }
      if (bill.journal_entry_id) {
        const billDate = toSqlDate(bill.bill_date) || todaySql();
        await this.assertNotLockedDate(conn, billDate);
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [bill.journal_entry_id]);
        await this.recalculateAccountBalances(conn);
      }
      await conn.query('DELETE FROM `solar_acc_vendor_bills` WHERE `id` = ?', [id]);
      await this.logAudit(conn, actor, 'VENDOR_PAYMENTS', 'DELETE_VENDOR_BILL', id, bill.bill_number, `Deleted unpaid vendor bill ${bill.bill_number}`);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async recordVendorPayment(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(data.amount || 0);
    const tdsDeducted = round2(data.tdsDeducted || 0);
    if (amount <= 0) throw new Error('Gross payment amount must be greater than zero.');
    if (tdsDeducted < 0 || tdsDeducted >= amount) throw new Error('TDS deducted must be >= 0 and less than gross settlement.');
    const netPaid = round2(amount - tdsDeducted);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const payDate = toSqlDate(data.paymentDate) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const [billRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1', [data.billId]);
      const bill = billRows?.[0];
      if (!bill) throw new Error('Vendor bill not found.');
      if (bill.status === 'DRAFT') throw new Error('Post/Open the vendor bill before recording payment.');
      if (amount > round2(Number(bill.balance_amount) + 0.01)) {
        throw new Error(`Payment ₹${amount.toFixed(2)} exceeds remaining bill balance ₹${Number(bill.balance_amount).toFixed(2)}.`);
      }

      const [bankRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [data.bankAccountId]);
      const bank = bankRows?.[0];
      if (!bank) throw new Error('Please select a valid Cash/Bank account.');

      const isCashBank = (await this.getRegisterBaseBehavior(conn, bank.account_type)) === 'CASH';
      const bankCoaId = bank.coa_account_id || (isCashBank ? settings.default_cash_account_id : settings.default_bank_account_id);
      const payId = `vpay-${Date.now()}-${randHex(3)}`;
      const paymentNumber = data.paymentNumber || `VPAY-${payDate.slice(0, 4)}-${randDigits(4)}`;

      const jLines: any[] = [
        {
          accountId: settings.default_ap_account_id || 'acc-2010',
          description: `Settlement of Bill ${bill.bill_number} - ${bill.vendor_name}`,
          projectId: bill.project_id || '',
          projectTitle: bill.project_title || '',
          partyType: 'VENDOR',
          partyId: bill.vendor_id,
          partyName: bill.vendor_name,
          debit: amount,
          credit: 0
        },
        {
          accountId: bankCoaId,
          description: `Paid via ${bank.account_name} (${data.paymentMode || 'NEFT'})`,
          projectId: bill.project_id || '',
          projectTitle: bill.project_title || '',
          partyType: 'VENDOR',
          partyId: bill.vendor_id,
          partyName: bill.vendor_name,
          bankAccountId: bank.id,
          debit: 0,
          credit: netPaid
        }
      ];

      if (tdsDeducted > 0) {
        jLines.push({
          accountId: settings.default_tds_account_id || 'acc-2150',
          description: `TDS ${data.tdsSection || bill.tds_section || '194C'} deducted from ${bill.vendor_name}`,
          projectId: bill.project_id || '',
          projectTitle: bill.project_title || '',
          partyType: 'VENDOR',
          partyId: bill.vendor_id,
          partyName: bill.vendor_name,
          debit: 0,
          credit: tdsDeducted
        });
      }

      const journalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: payDate,
          referenceType: 'VENDOR_PAYMENT',
          referenceId: payId,
          referenceNumber: paymentNumber,
          narration: `Vendor payment ${paymentNumber} to ${bill.vendor_name} for Bill ${bill.bill_number}`,
          status: 'POSTED',
          lines: jLines
        },
        actor
      );

      await conn.query(
        `INSERT INTO \`solar_acc_vendor_payments\`
         (\`id\`, \`payment_number\`, \`bill_id\`, \`vendor_id\`, \`vendor_name\`, \`payment_date\`, \`amount\`, \`tds_deducted\`, \`net_paid\`, \`bank_account_id\`, \`payment_mode\`, \`reference_no\`, \`notes\`, \`journal_entry_id\`, \`recorded_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payId, paymentNumber, bill.id, bill.vendor_id, bill.vendor_name, payDate,
          amount, tdsDeducted, netPaid, bank.id, data.paymentMode || 'Bank NEFT/RTGS',
          data.referenceNo || '', data.notes || '', journalEntryId, String(actor?.name || 'Admin')
        ]
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
        [netPaid, bank.id]
      );

      const newPaid = round2(Number(bill.paid_amount || 0) + amount);
      const returned = round2(Number(bill.returned_amount || 0));
      const refunded = round2(Number(bill.refunded_amount || 0));
      const netPaidBill = round2(Math.max(0, newPaid - refunded));
      const newBal = round2(Math.max(0, Number(bill.total_amount || 0) - returned - netPaidBill));
      const newStatus = newBal <= 0.01 ? 'PAID' : 'PARTIAL';
      await conn.query(
        'UPDATE `solar_acc_vendor_bills` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
        [newPaid, newBal, newStatus, bill.id]
      );

      if (bill.po_id) {
        const poPayStatus = newStatus === 'PAID' ? 'PAID' : 'PARTIALLY_PAID';
        await conn.query(
          'UPDATE `solar_purchase_orders` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = ? WHERE `id` = ?',
          [newPaid, newBal, poPayStatus, bank.id, bill.po_id]
        );
      }

      if (tdsDeducted > 0) {
        const [vRows]: any = await conn.query('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1', [bill.vendor_id]);
        const pan = vRows?.[0]?.pan_number || '';
        const tdsRate = round2((tdsDeducted / Math.max(1, amount)) * 100);
        await conn.query(
          `INSERT INTO \`solar_acc_tds_entries\`
           (\`id\`, \`section\`, \`party_type\`, \`party_id\`, \`party_name\`, \`pan_number\`, \`source_type\`, \`source_id\`, \`source_number\`, \`deduction_date\`, \`gross_amount\`, \`tds_rate\`, \`tds_amount\`, \`status\`)
           VALUES (?, ?, 'VENDOR', ?, ?, ?, 'VENDOR_PAYMENT', ?, ?, ?, ?, ?, ?, 'DEDUCTED')`,
          [
            `tds-${Date.now()}-${randHex(3)}`,
            data.tdsSection || bill.tds_section || '194C',
            bill.vendor_id,
            bill.vendor_name,
            pan,
            payId,
            paymentNumber,
            payDate,
            amount,
            tdsRate,
            tdsDeducted
          ]
        );
      }

      await this.logAudit(
        conn,
        actor,
        'VENDOR_PAYMENTS',
        'RECORD_VENDOR_PAYMENT',
        payId,
        paymentNumber,
        `Paid ₹${netPaid.toFixed(2)} (TDS ₹${tdsDeducted.toFixed(2)}) to ${bill.vendor_name} for Bill ${bill.bill_number}`
      );
      await conn.commit();
      return { id: payId, paymentNumber, amount, tdsDeducted, netPaid, billStatus: newStatus, journalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteVendorPayment(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [vpRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_payments` WHERE `id` = ? LIMIT 1', [id]);
      const vp = vpRows?.[0];
      if (!vp) throw new Error('Vendor payment not found.');

      const payDate = toSqlDate(vp.payment_date) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const [tdsRows]: any = await conn.query(
        "SELECT * FROM `solar_acc_tds_entries` WHERE `source_type` = 'VENDOR_PAYMENT' AND `source_id` = ?",
        [id]
      );
      for (const t of tdsRows || []) {
        if (t.status === 'DEPOSITED') {
          throw new Error('Cannot reverse vendor payment because deducted TDS has already been deposited via challan.');
        }
      }
      await conn.query(
        "DELETE FROM `solar_acc_tds_entries` WHERE `source_type` = 'VENDOR_PAYMENT' AND `source_id` = ?",
        [id]
      );

      if (vp.bank_account_id) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
          [round2(Number(vp.net_paid || 0)), vp.bank_account_id]
        );
      }

      const [billRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1', [vp.bill_id]);
      const bill = billRows?.[0];
      if (bill) {
        const newPaid = round2(Math.max(0, Number(bill.paid_amount || 0) - Number(vp.amount || 0)));
        const returned = round2(Number(bill.returned_amount || 0));
        const refunded = round2(Number(bill.refunded_amount || 0));
        const netPaidBill = round2(Math.max(0, newPaid - refunded));
        const newBal = round2(Math.max(0, Number(bill.total_amount || 0) - returned - netPaidBill));
        const newStatus = newBal <= 0.01 ? 'PAID' : (netPaidBill > 0.01 ? 'PARTIAL' : 'OPEN');
        await conn.query(
          'UPDATE `solar_acc_vendor_bills` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
          [newPaid, newBal, newStatus, bill.id]
        );
        if (bill.po_id) {
          const poPayStatus = newStatus === 'PAID' ? 'PAID' : (newStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : 'PENDING');
          await conn.query(
            'UPDATE `solar_purchase_orders` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
            [newPaid, newBal, poPayStatus, bill.po_id]
          );
        }
      }

      if (vp.journal_entry_id) {
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [vp.journal_entry_id]);
        await this.recalculateAccountBalances(conn);
      }

      await conn.query('DELETE FROM `solar_acc_vendor_payments` WHERE `id` = ?', [id]);
      await this.logAudit(
        conn,
        actor,
        'VENDOR_PAYMENTS',
        'DELETE_VENDOR_PAYMENT',
        id,
        vp.payment_number,
        `Reversed vendor payment ${vp.payment_number} (${vp.vendor_name}) for ₹${Number(vp.amount || 0).toFixed(2)}`
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async saveBankAccount(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const id = data.id || `bank-${Date.now()}-${randHex(3)}`;
    const accountName = String(data.accountName || '').trim();
    if (!accountName) throw createHttpError('Account name is required.', 400);

    const opening = round2(data.openingBalance || 0);
    const rawRegType = String(data.accountType || 'BANK').trim().toUpperCase();
    let accountType = rawRegType || 'BANK';
    let baseBehavior: 'CASH' | 'BANK' | 'OVERDRAFT' =
      accountType === 'CASH'
        ? 'CASH'
        : isOverdraftCodePattern(accountType)
          ? 'OVERDRAFT'
          : 'BANK';

    if (accountType !== 'CASH' && accountType !== 'BANK' && accountType !== 'OVERDRAFT') {
      const [regOptRows]: any = await pool.query(
        "SELECT `code`, `label`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1",
        [accountType]
      );
      if (!regOptRows?.length) {
        throw createHttpError(`Register type "${accountType}" is not registered or active.`, 400);
      }
      try {
        const meta = regOptRows[0].metadata_json ? JSON.parse(regOptRows[0].metadata_json) : {};
        const behav = String(meta.baseBehavior || '').trim().toUpperCase();
        if (behav === 'OVERDRAFT' || isOverdraftCodePattern(regOptRows[0].code, regOptRows[0].label, meta)) {
          baseBehavior = 'OVERDRAFT';
        } else if (behav === 'CASH') {
          baseBehavior = 'CASH';
        } else {
          baseBehavior = 'BANK';
        }
      } catch {}
    }

    // Prevent saving Overdraft-named accounts as Asset Bank/Cash registers
    if (baseBehavior !== 'OVERDRAFT' && isOverdraftTextPattern(accountName)) {
      throw createHttpError(
        'Overdraft / OD accounts must use Register Type "Overdraft / OD Account" so they are classified under Liabilities → Loans & Borrowings, not Assets.',
        400
      );
    }

    const [existingRows]: any = await pool.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [id]);
    const existing = existingRows?.[0];
    const currentBalance = existing
      ? round2(Number(existing.current_balance || 0) + (opening - round2(Number(existing.opening_balance || 0))))
      : opening;

    let coaAccountId = String(data.coaAccountId || '').trim();
    if (!coaAccountId) {
      coaAccountId =
        baseBehavior === 'OVERDRAFT'
          ? 'acc-2050'
          : baseBehavior === 'CASH'
            ? 'acc-1010'
            : 'acc-1020';
    }

    if (data.createCoaLedger && (!existing || (baseBehavior === 'OVERDRAFT' && (coaAccountId === 'acc-1020' || coaAccountId === 'acc-1010')))) {
      const code = baseBehavior === 'OVERDRAFT' ? await this.allocateOverdraftCoaCode(pool) : `10${randDigits(2)}`;
      const coaId = baseBehavior === 'OVERDRAFT' ? `acc-od-${code}-${Date.now()}` : `acc-${code}-${Date.now()}`;
      await this.saveAccount(pool, {
        id: coaId,
        code,
        name: accountName,
        accountType: baseBehavior === 'OVERDRAFT' ? 'LIABILITY' : 'ASSET',
        subType: baseBehavior === 'OVERDRAFT' ? 'Loans & Borrowings' : (baseBehavior === 'CASH' ? 'Cash' : 'Bank'),
        openingBalance: baseBehavior === 'OVERDRAFT' ? round2(-opening) : opening,
        isSystem: false,
        isActive: true
      }, actor);
      coaAccountId = coaId;
    } else {
      const [coaRows]: any = await pool.query('SELECT `id`, `account_type`, `sub_type` FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1', [coaAccountId]);
      const linkedCoa = coaRows?.[0];
      if (!linkedCoa) {
        throw createHttpError('Selected Chart of Accounts ledger was not found.', 400);
      }
      const cls = await this.resolveAccountBaseGroup(pool, linkedCoa.account_type);
      if (baseBehavior === 'OVERDRAFT') {
        if (coaAccountId === 'acc-1010' || coaAccountId === 'acc-1020' || cls.baseGroup !== 'LIABILITY') {
          throw createHttpError(
            'Overdraft / OD accounts cannot be linked to Asset or Cash/Bank ledgers. Assign a Liabilities → Loans & Borrowings ledger.',
            400
          );
        }
      } else if (cls.baseGroup === 'LIABILITY') {
        throw createHttpError(
          'Standard Cash and Bank Asset registers cannot be linked to a Liability ledger. Use Overdraft / OD Account type for borrowing facilities.',
          400
        );
      }
    }

    if (data.isPrimary) {
      await pool.query('UPDATE `solar_acc_bank_accounts` SET `is_primary` = 0');
    }

    await pool.query(
      `INSERT INTO \`solar_acc_bank_accounts\`
       (\`id\`, \`account_name\`, \`account_type\`, \`bank_name\`, \`account_number\`, \`ifsc_code\`, \`branch\`, \`coa_account_id\`, \`opening_balance\`, \`current_balance\`, \`is_primary\`, \`is_active\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`account_name\` = VALUES(\`account_name\`), \`account_type\` = VALUES(\`account_type\`),
         \`bank_name\` = VALUES(\`bank_name\`), \`account_number\` = VALUES(\`account_number\`),
         \`ifsc_code\` = VALUES(\`ifsc_code\`), \`branch\` = VALUES(\`branch\`),
         \`coa_account_id\` = VALUES(\`coa_account_id\`), \`opening_balance\` = VALUES(\`opening_balance\`),
         \`current_balance\` = VALUES(\`current_balance\`), \`is_primary\` = VALUES(\`is_primary\`), \`is_active\` = VALUES(\`is_active\`)`,
      [
        id, accountName, accountType, data.bankName || '', data.accountNumber || '',
        data.ifscCode || '', data.branch || '', coaAccountId, opening, currentBalance,
        data.isPrimary ? 1 : 0, data.isActive === false ? 0 : 1
      ]
    );
    await this.logAudit(pool, actor, 'CASH_BANK', existing ? 'UPDATE_BANK_ACCOUNT' : 'CREATE_BANK_ACCOUNT', id, accountName, `Saved ${accountType} account: ${accountName}`);
    return { id, accountName, coaAccountId, accountType, currentBalance };
  }

  public async deleteBankAccount(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [id]);
    const bank = rows?.[0];
    if (!bank) throw new Error('Cash/Bank register not found.');
    if (bank.is_primary) throw new Error('Cannot delete the primary Cash/Bank account. Assign another primary account or deactivate it instead.');

    const checks: Array<[string, string, any[]]> = [
      ['solar_payments', 'bank_account_id = ?', [id]],
      ['solar_acc_vendor_payments', 'bank_account_id = ?', [id]],
      ['solar_vendor_sales_payments', 'bank_account_id = ?', [id]],
      ['solar_sales_returns', 'bank_account_id = ?', [id]],
      ['solar_purchase_returns', 'bank_account_id = ?', [id]],
      ['solar_acc_bank_transfers', 'from_account_id = ? OR to_account_id = ?', [id, id]],
      ['solar_acc_bank_reconciliations', 'bank_account_id = ?', [id]],
      ['solar_expenses', 'bank_account_id = ?', [id]],
      ['solar_acc_fixed_assets', 'payment_bank_account_id = ?', [id]],
      ['solar_acc_suspense_transfers', 'bank_account_id = ?', [id]]
    ];
    for (const [tbl, cond, params] of checks) {
      const [cntRows]: any = await pool.query(`SELECT COUNT(*) AS cnt FROM \`${tbl}\` WHERE ${cond}`, params);
      if (Number(cntRows?.[0]?.cnt || 0) > 0) {
        throw new Error('Cannot delete a Cash/Bank register with linked transactions or reconciliations. Deactivate it instead.');
      }
    }

    await pool.query('DELETE FROM `solar_acc_bank_accounts` WHERE `id` = ?', [id]);
    await this.logAudit(pool, actor, 'CASH_BANK', 'DELETE_BANK_ACCOUNT', id, bank.account_name, `Deleted ${bank.account_type} account: ${bank.account_name}`);
  }

  public async recordBankTransfer(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(data.amount || 0);
    if (amount <= 0) throw new Error('Transfer amount must be positive.');
    if (!data.fromAccountId || !data.toAccountId || data.fromAccountId === data.toAccountId) {
      throw new Error('Source and destination accounts must be different.');
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const transferDate = toSqlDate(data.transferDate) || todaySql();
      await this.assertNotLockedDate(conn, transferDate);

      const [fromRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [data.fromAccountId]);
      const [toRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [data.toAccountId]);
      const fromAcc = fromRows?.[0];
      const toAcc = toRows?.[0];
      if (!fromAcc || !toAcc) throw new Error('Invalid source or destination cash/bank account.');

      const id = `xfer-${Date.now()}-${randHex(3)}`;
      const transferNumber = `TRF-${transferDate.slice(0, 4)}-${randDigits(4)}`;

      const fromBehavior = await this.getRegisterBaseBehavior(conn, fromAcc.account_type);
      const toBehavior = await this.getRegisterBaseBehavior(conn, toAcc.account_type);
      const fromCoa = fromAcc.coa_account_id || (fromBehavior === 'CASH' ? 'acc-1010' : fromBehavior === 'OVERDRAFT' ? 'acc-2050' : 'acc-1020');
      const toCoa = toAcc.coa_account_id || (toBehavior === 'CASH' ? 'acc-1010' : toBehavior === 'OVERDRAFT' ? 'acc-2050' : 'acc-1020');

      const journalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: transferDate,
          referenceType: 'CONTRA_TRANSFER',
          referenceId: id,
          referenceNumber: transferNumber,
          narration: `Contra Transfer ${transferNumber}: ${fromAcc.account_name} -> ${toAcc.account_name}`,
          status: 'POSTED',
          lines: [
            { accountId: toCoa, description: `Transfer in from ${fromAcc.account_name}`, bankAccountId: toAcc.id, debit: amount, credit: 0 },
            { accountId: fromCoa, description: `Transfer out to ${toAcc.account_name}`, bankAccountId: fromAcc.id, debit: 0, credit: amount }
          ]
        },
        actor
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
        [amount, fromAcc.id]
      );
      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
        [amount, toAcc.id]
      );

      await conn.query(
        `INSERT INTO \`solar_acc_bank_transfers\`
         (\`id\`, \`transfer_number\`, \`transfer_date\`, \`from_account_id\`, \`to_account_id\`, \`amount\`, \`mode\`, \`reference_no\`, \`notes\`, \`journal_entry_id\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, transferNumber, transferDate, fromAcc.id, toAcc.id, amount,
          data.mode || 'Bank Transfer', data.referenceNo || '', data.notes || '', journalEntryId,
          String(actor?.name || 'Admin')
        ]
      );

      await this.logAudit(
        conn,
        actor,
        'CASH_BANK',
        'CONTRA_TRANSFER',
        id,
        transferNumber,
        `Transferred ₹${amount.toFixed(2)} from ${fromAcc.account_name} to ${toAcc.account_name}`
      );
      await conn.commit();
      return { id, transferNumber, amount, journalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteBankTransfer(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_bank_transfers` WHERE `id` = ? LIMIT 1', [id]);
      const tr = rows?.[0];
      if (!tr) throw new Error('Bank transfer not found.');

      const trDate = toSqlDate(tr.transfer_date) || todaySql();
      await this.assertNotLockedDate(conn, trDate);

      const amt = round2(Number(tr.amount || 0));
      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
        [amt, tr.from_account_id]
      );
      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
        [amt, tr.to_account_id]
      );

      if (tr.journal_entry_id) {
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [tr.journal_entry_id]);
        await this.recalculateAccountBalances(conn);
      }

      await conn.query('DELETE FROM `solar_acc_bank_transfers` WHERE `id` = ?', [id]);
      await this.logAudit(conn, actor, 'CASH_BANK', 'DELETE_BANK_TRANSFER', id, tr.transfer_number, `Reversed contra transfer ${tr.transfer_number} (₹${amt.toFixed(2)})`);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async saveBankReconciliation(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const id = data.id || `brec-${Date.now()}-${randHex(3)}`;
    const statementDate = toSqlDate(data.statementDate) || todaySql();
    const bookBalance = round2(data.bookBalance || 0);
    const statementBalance = round2(data.statementBalance || 0);
    const difference = round2(statementBalance - bookBalance);
    const status = data.status === 'RECONCILED' ? 'RECONCILED' : 'DRAFT';
    const clearedTxnIds = Array.isArray(data.clearedTxnIds) ? data.clearedTxnIds : [];

    await pool.query(
      `INSERT INTO \`solar_acc_bank_reconciliations\`
       (\`id\`, \`bank_account_id\`, \`statement_date\`, \`book_balance\`, \`statement_balance\`, \`cleared_txn_ids_json\`, \`difference\`, \`status\`, \`notes\`, \`reconciled_by\`, \`reconciled_at\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`bank_account_id\` = VALUES(\`bank_account_id\`), \`statement_date\` = VALUES(\`statement_date\`), \`book_balance\` = VALUES(\`book_balance\`),
         \`statement_balance\` = VALUES(\`statement_balance\`), \`cleared_txn_ids_json\` = VALUES(\`cleared_txn_ids_json\`),
         \`difference\` = VALUES(\`difference\`), \`status\` = VALUES(\`status\`),
         \`notes\` = VALUES(\`notes\`), \`reconciled_by\` = VALUES(\`reconciled_by\`), \`reconciled_at\` = VALUES(\`reconciled_at\`)`,
      [
        id,
        data.bankAccountId,
        statementDate,
        bookBalance,
        statementBalance,
        JSON.stringify(clearedTxnIds),
        difference,
        status,
        data.notes || '',
        status === 'RECONCILED' ? String(actor?.name || 'Admin') : '',
        status === 'RECONCILED' ? new Date().toISOString() : null
      ]
    );
    await this.logAudit(pool, actor, 'CASH_BANK', 'BANK_RECONCILIATION', id, statementDate, `Saved bank reconciliation (${status}) diff ₹${difference.toFixed(2)}`);
    return { id, difference, status };
  }

  public async deleteBankReconciliation(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_acc_bank_reconciliations` WHERE `id` = ? LIMIT 1', [id]);
    const rec = rows?.[0];
    if (!rec) throw new Error('Bank reconciliation record not found.');
    if (rec.status === 'RECONCILED') {
      throw new Error('Completed bank reconciliations cannot be deleted.');
    }
    await pool.query('DELETE FROM `solar_acc_bank_reconciliations` WHERE `id` = ?', [id]);
    await this.logAudit(pool, actor, 'CASH_BANK', 'DELETE_BANK_RECONCILIATION', id, toSqlDate(rec.statement_date) || id, `Deleted draft bank reconciliation ${id}`);
  }

  public async saveExpenseWithWorkflow(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(data.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw createHttpError('Expense amount must be greater than zero.', 400);
    }

    const rawTdsPct = data.tdsPercentage !== undefined && data.tdsPercentage !== null && data.tdsPercentage !== ''
      ? Number(data.tdsPercentage)
      : 0;
    if (!Number.isFinite(rawTdsPct) || rawTdsPct < 0) {
      throw createHttpError('TDS percentage cannot be negative.', 400);
    }
    if (rawTdsPct > 100) {
      throw createHttpError('TDS percentage cannot exceed 100%.', 400);
    }
    const tdsPercentage = round2(rawTdsPct);

    const hasExplicitTdsAmount =
      data.tdsAmount !== undefined && data.tdsAmount !== null && data.tdsAmount !== '';
    const rawTdsAmt = hasExplicitTdsAmount
      ? Number(data.tdsAmount)
      : round2((amount * tdsPercentage) / 100);
    if (!Number.isFinite(rawTdsAmt) || rawTdsAmt < 0) {
      throw createHttpError('TDS amount cannot be negative.', 400);
    }
    const tdsAmount = round2(rawTdsAmt);
    if (tdsAmount > amount) {
      throw createHttpError('TDS amount cannot exceed the total expense amount.', 400);
    }
    const netPayable = round2(Math.max(0, amount - tdsAmount));

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const id = data.id || `exp-${Date.now()}-${randHex(3)}`;
      const expDate = toSqlDate(data.expenseDate || data.date) || todaySql();

      const [existingRows]: any = await conn.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE', [id]);
      const existing = existingRows?.[0];
      if (existing && (String(existing.settlement_method || '').toUpperCase() === 'PAYROLL' || String(existing.payslip_id || '').trim() !== '')) {
        throw createHttpError(
          `This expense claim is already linked to Payslip ${existing.payslip_number || existing.payslip_id} and cannot be modified here.`,
          400
        );
      }

      const actorRoleUpper = String(actor?.role || '').trim().toUpperCase();
      const actorName = String(actor?.name || actor?.email || 'Admin').trim();
      const isPrivilegedApprover = ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'HR MANAGER'].includes(actorRoleUpper);

      let callerClaimProfile: { employeeId: string; employeeName: string; aliasIds: string[] } | null = null;
      if (!isPrivilegedApprover) {
        callerClaimProfile = await this.resolveEmployeeProfileForClaim(conn, actor);
        if (existing) {
          const expEmpId = String(existing.employee_id || '').trim();
          if (!expEmpId || !callerClaimProfile.aliasIds.includes(expEmpId)) {
            throw createHttpError('Forbidden: You can only modify your own expense claims.', 403);
          }
          if (['APPROVED', 'PAID'].includes(String(existing.status || '').toUpperCase())) {
            throw createHttpError('Forbidden: Approved or paid expense claims cannot be modified.', 403);
          }
        }
        const reqStatusUpper = String(data.status || '').trim().toUpperCase();
        if (Boolean(data.markAsPaid) || reqStatusUpper === 'APPROVED' || reqStatusUpper === 'PAID') {
          throw createHttpError('Access denied: Admin, HR Manager, or Accountant authorization is required to approve or pay expenses.', 403);
        }
      }

      const wasPaidOrPosted = Boolean(existing && (existing.status === 'PAID' || existing.journal_entry_id));
      const requestedMarkAsPaid = Boolean(data.markAsPaid) || String(data.status || '').trim().toUpperCase() === 'PAID';
      const shouldPayNow = wasPaidOrPosted || requestedMarkAsPaid;

      if (shouldPayNow && !['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(actorRoleUpper)) {
        throw createHttpError(
          wasPaidOrPosted
            ? 'Access denied: Admin or Accountant authorization is required to edit a disbursed expense.'
            : 'Access denied: Admin or Accountant authorization is required to record an immediate expense payment.',
          403
        );
      }

      const requestedPaidDate = data.paidDate ? (toSqlDate(data.paidDate) || expDate) : expDate;
      if (wasPaidOrPosted) {
        const oldExpDate = toSqlDate(existing.expense_date) || todaySql();
        await this.assertNotLockedDate(conn, oldExpDate);
        await this.assertNotLockedDate(conn, expDate);
      } else if (shouldPayNow) {
        await this.assertNotLockedDate(conn, requestedPaidDate);
        await this.assertNotLockedDate(conn, expDate);
      }

      const [existingTdsRows]: any = await conn.query(
        "SELECT * FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ? FOR UPDATE",
        [id]
      );
      for (const tdsRow of existingTdsRows || []) {
        if (String(tdsRow.status || '').toUpperCase() === 'DEPOSITED') {
          throw createHttpError(
            `Cannot modify this expense because its deducted TDS has already been deposited via challan${tdsRow.challan_no ? ` (${tdsRow.challan_no})` : ''}.`,
            400
          );
        }
      }

      const expNo = data.expenseNumber || existing?.expense_number || `EXP-${expDate.slice(0, 4)}-${randDigits(4)}`;
      const gstAmount = round2(data.gstAmount || 0);
      if (gstAmount < 0) {
        throw createHttpError('GST amount cannot be negative.', 400);
      }
      const itcEligible = Boolean(data.itcEligible && gstAmount > 0);
      const rawEntryType = String(data.expenseType || existing?.expense_type || 'DIRECT_EXPENSE').trim().toUpperCase();
      const expenseType = rawEntryType || 'DIRECT_EXPENSE';
      let requiresEmployee = expenseType === 'REIMBURSEMENT';
      let customRequireApproval = expenseType === 'REIMBURSEMENT';

      if (expenseType !== 'DIRECT_EXPENSE' && expenseType !== 'REIMBURSEMENT') {
        const [entRows]: any = await conn.query(
          "SELECT `code`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ENTRY_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1",
          [expenseType]
        );
        if (!entRows?.length) {
          throw createHttpError(`Entry type "${expenseType}" is not registered or active.`, 400);
        }
        try {
          const meta = entRows[0].metadata_json ? JSON.parse(entRows[0].metadata_json) : {};
          requiresEmployee = Boolean(meta.requiresEmployee);
          customRequireApproval = Boolean(meta.requireApproval || meta.requiresEmployee);
        } catch {}
      }

      const vendorId = String(data.vendorId || '').trim();
      let resolvedVendorName = '';
      if (vendorId) {
        const [vRows]: any = await conn.query('SELECT `id`, `name` FROM `solar_vendors` WHERE `id` = ? LIMIT 1', [vendorId]);
        if (!vRows?.length) {
          throw createHttpError('Selected vendor record was not found.', 400);
        }
        resolvedVendorName = String(vRows[0].name || '').trim();
      }

      const creditorId = String(data.creditorId || '').trim();
      let creditorName = '';
      if (creditorId) {
        const [cRows]: any = await conn.query('SELECT `id`, `name` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1', [creditorId]);
        if (!cRows?.length) {
          throw createHttpError('Selected creditor record was not found.', 400);
        }
        creditorName = String(cRows[0].name || '').trim();
      } else if (data.creditorName) {
        creditorName = String(data.creditorName).trim().slice(0, 255);
      }

      const rawEmployeeId = String(data.employeeId || '').trim();
      let resolvedEmployeeId = rawEmployeeId;
      let employeeName = String(data.employeeName || '').trim();
      if (!isPrivilegedApprover && callerClaimProfile) {
        if (rawEmployeeId && !callerClaimProfile.aliasIds.includes(rawEmployeeId)) {
          throw createHttpError('Forbidden: You can only submit or edit expense claims for your own employee profile.', 403);
        }
        resolvedEmployeeId = callerClaimProfile.employeeId;
        employeeName = callerClaimProfile.employeeName || employeeName;
      } else if (rawEmployeeId) {
        try {
          const resolvedEmp = await this.resolveEmployeeProfileForClaim(conn, actor, rawEmployeeId);
          resolvedEmployeeId = resolvedEmp.employeeId;
          employeeName = resolvedEmp.employeeName || employeeName;
        } catch (empErr: any) {
          if (existing && String(existing.employee_id || '').trim() === rawEmployeeId) {
            employeeName = employeeName || String(existing.employee_name || '').trim();
          } else {
            throw empErr;
          }
        }
      } else if (requiresEmployee && !existing) {
        throw createHttpError('Please select an employee for this employee reimbursement.', 400);
      }

      const rawCustomVendor = String(data.vendorName || '').trim();
      const storedVendorName =
        (requiresEmployee && employeeName)
          ? employeeName
          : resolvedVendorName || creditorName || rawCustomVendor || 'General Expense';

      const resolvedCategory =
        String(data.category ?? '').trim() ||
        String(existing?.category || '').trim() ||
        'General Expense';
      const resolvedDescription =
        String(data.description ?? '').trim() ||
        String(data.notes ?? '').trim() ||
        String(existing?.description || '').trim() ||
        resolvedCategory;
      const resolvedReferenceNo = String(data.referenceNo || '').trim();

      // Prevent duplicate submissions on new expense creation
      if (!existing && resolvedEmployeeId) {
        if (resolvedReferenceNo) {
          const [dupRefRows]: any = await conn.query(
            `SELECT \`id\`, \`expense_number\` FROM \`solar_expenses\`
             WHERE \`employee_id\` = ? AND \`reference_no\` = ? AND \`amount\` = ? AND \`status\` != 'REJECTED'
             LIMIT 1 FOR UPDATE`,
            [resolvedEmployeeId, resolvedReferenceNo, amount]
          );
          if (dupRefRows?.length) {
            throw createHttpError(
              `Duplicate submission prevented: Claim ${dupRefRows[0].expense_number} with reference "${resolvedReferenceNo}" and amount ₹${amount.toFixed(2)} already exists.`,
              409
            );
          }
        }
        const [dupRecentRows]: any = await conn.query(
          `SELECT \`id\`, \`expense_number\` FROM \`solar_expenses\`
           WHERE \`employee_id\` = ? AND \`expense_date\` = ? AND \`category\` = ? AND \`amount\` = ?
             AND COALESCE(\`description\`, \`notes\`, '') = ?
             AND \`created_at\` >= (NOW() - INTERVAL 15 SECOND)
           LIMIT 1 FOR UPDATE`,
          [resolvedEmployeeId, expDate, resolvedCategory, amount, resolvedDescription]
        );
        if (dupRecentRows?.length) {
          throw createHttpError(
            `Duplicate submission prevented: An identical reimbursement (${dupRecentRows[0].expense_number}) was just recorded.`,
            409
          );
        }
      }

      // Validate explicit Bank/Cash account (mandatory when recording/editing an actual payment; optional when unpaid/pending)
      const providedBankId =
        data.bankAccountId !== undefined
          ? String(data.bankAccountId || '').trim()
          : String(existing?.bank_account_id || '').trim();

      let selectedBank: any = null;
      if (shouldPayNow) {
        const candidateBankId = providedBankId || String(existing?.bank_account_id || '').trim();
        if (!candidateBankId) {
          throw createHttpError('Please select a Cash or Bank account to record this payment.', 400);
        }
        const [bankRows]: any = await conn.query(
          'SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1 FOR UPDATE',
          [candidateBankId]
        );
        selectedBank = bankRows?.[0] || null;
        if (!selectedBank) {
          throw createHttpError('Selected Cash/Bank account was not found.', 400);
        }
        if (Number(selectedBank.is_active ?? 1) === 0) {
          throw createHttpError('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
        }
      } else if (providedBankId) {
        const [bankRows]: any = await conn.query(
          'SELECT `id`, `account_name`, `is_active` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1',
          [providedBankId]
        );
        selectedBank = bankRows?.[0] || null;
        if (!selectedBank) {
          throw createHttpError('Selected Cash/Bank account was not found.', 400);
        }
        if (Number(selectedBank.is_active ?? 1) === 0) {
          throw createHttpError('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
        }
      }

      const resolvedPaymentMode =
        String(data.paymentMode ?? '').trim() ||
        (shouldPayNow && selectedBank?.account_name ? String(selectedBank.account_name) : '') ||
        String(existing?.payment_mode || '').trim() ||
        'Bank Payment';

      let prevJeDate = '';
      let prevBankId = '';
      let hadPostedJournal = false;
      if (wasPaidOrPosted) {
        const oldExpDate = toSqlDate(existing.expense_date) || todaySql();
        const [jeRows]: any = await conn.query(
          "SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR (`reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ?)) FOR UPDATE",
          [existing.journal_entry_id || '', id]
        );
        for (const je of jeRows || []) {
          const jeDate = toSqlDate(je.entry_date) || oldExpDate;
          await this.assertNotLockedDate(conn, jeDate);
          if (!prevJeDate) prevJeDate = jeDate;
          hadPostedJournal = true;
          if (je.status === 'POSTED') {
            const [jeLines]: any = await conn.query(
              'SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? FOR UPDATE',
              [je.id]
            );
            let restoredFromLines = false;
            for (const line of jeLines || []) {
              const lineBankId = String(line.bank_account_id || '').trim();
              if (lineBankId) {
                if (!prevBankId) prevBankId = lineBankId;
                const restoreDelta = round2(Number(line.credit || 0) - Number(line.debit || 0));
                if (Math.abs(restoreDelta) > 0.001) {
                  await conn.query(
                    'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
                    [restoreDelta, lineBankId]
                  );
                }
                restoredFromLines = true;
              }
            }
            if (!restoredFromLines && existing.bank_account_id && je.id === existing.journal_entry_id) {
              const prevNet = round2(
                existing.net_payable !== undefined && existing.net_payable !== null
                  ? Number(existing.net_payable)
                  : Math.max(0, Number(existing.amount || 0) - Number(existing.tds_amount || 0))
              );
              if (prevNet > 0) {
                await conn.query(
                  'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
                  [prevNet, existing.bank_account_id]
                );
              }
            }
          }
          await conn.query('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [je.id]);
          await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [je.id]);
        }
        await conn.query(
          "DELETE FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ?",
          [id]
        );
        if (hadPostedJournal) {
          await this.recalculateAccountBalances(conn);
        }
      } else if (shouldPayNow) {
        // Prevent duplicate EXPENSE_PAYMENT ledger postings for newly paid expenses
        const [dupPaymentJeRows]: any = await conn.query(
          "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ? LIMIT 1 FOR UPDATE",
          [id]
        );
        if (dupPaymentJeRows?.length) {
          throw createHttpError('A payment ledger entry already exists for this expense.', 400);
        }
        // If this unpaid claim previously posted an accrual journal on acc-2200, supersede it cleanly so edited amounts/accounts post accurately once
        if (existing?.approval_journal_entry_id) {
          const [accrualJes]: any = await conn.query(
            "SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR (`reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ?)) FOR UPDATE",
            [existing.approval_journal_entry_id, id]
          );
          let removedAccrual = false;
          for (const je of accrualJes || []) {
            await this.assertNotLockedDate(conn, toSqlDate(je.entry_date) || expDate);
            await conn.query('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [je.id]);
            await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [je.id]);
            removedAccrual = true;
          }
          if (removedAccrual) {
            await this.recalculateAccountBalances(conn);
          }
        }
      }

      const needsApproval = Boolean(settings.require_expense_approval) && amount >= Number(settings.approval_threshold || 0);
      let status = shouldPayNow ? 'PAID' : (data.status && data.status !== 'PAID' ? data.status : '');
      if (!isPrivilegedApprover) {
        const requestedUpper = String(data.status || '').trim().toUpperCase();
        status = requestedUpper === 'DRAFT' ? 'DRAFT' : 'PENDING_APPROVAL';
      } else if (!status || (existing && existing.status === 'REJECTED' && !shouldPayNow)) {
        status = (customRequireApproval || needsApproval) ? 'PENDING_APPROVAL' : 'APPROVED';
      }

      const nowIso = new Date().toISOString();
      const expenseAccountId = data.expenseAccountId || existing?.expense_account_id || (requiresEmployee ? 'acc-5040' : 'acc-5050');
      const approvedByValue = shouldPayNow
        ? (existing?.approved_by || actorName)
        : (status === 'APPROVED' ? (existing?.approved_by || actorName || 'Auto-Approved') : '');
      const approvedAtValue = shouldPayNow
        ? (existing?.approved_at || nowIso)
        : (status === 'APPROVED' ? (existing?.approved_at || nowIso) : null);
      const initialBankAccountId = selectedBank?.id || providedBankId || (wasPaidOrPosted ? prevBankId : '');
      const settlementMethod = shouldPayNow ? 'SEPARATE_PAYMENT' : (existing?.settlement_method || 'NONE');
      const paidAtValue = shouldPayNow ? (existing?.paid_at || nowIso) : null;
      const paidByValue = shouldPayNow ? (existing?.paid_by || actorName) : '';
      const approvalJournalToPersist = shouldPayNow ? '' : (existing?.approval_journal_entry_id || '');
      const isEmployeeClaimFlag = (requiresEmployee || Boolean(Number(existing?.is_employee_claim || 0))) ? 1 : 0;

      const history = this.parseJsonArraySafe(existing?.approval_history_json);
      if (!existing) {
        history.push(
          this.buildHistoryEntry(
            shouldPayNow ? 'RECORDED_AND_PAID' : 'SUBMITTED',
            actor,
            shouldPayNow && selectedBank ? `Recorded & paid via ${selectedBank.account_name}` : 'Recorded in finance workflow',
            shouldPayNow ? { settlementMethod: 'SEPARATE_PAYMENT' } : undefined
          )
        );
      } else if (!wasPaidOrPosted && shouldPayNow && selectedBank) {
        history.push(
          this.buildHistoryEntry('PAID', actor, `Paid via ${selectedBank.account_name}`, {
            settlementMethod: 'SEPARATE_PAYMENT'
          })
        );
      }

      const payrollMonth = expDate.slice(0, 7);
      const submittedByVal = String(existing?.submitted_by || '').trim() || actorName;
      const submittedAtVal = String(existing?.submitted_at || '').trim() || nowIso;

      await conn.query(
        `INSERT INTO \`solar_expenses\`
         (\`id\`, \`expense_number\`, \`project_id\`, \`project_code\`, \`vendor_id\`, \`vendor_name\`, \`creditor_id\`, \`creditor_name\`, \`category\`, \`amount\`, \`tds_percentage\`, \`tds_amount\`, \`net_payable\`, \`expense_date\`, \`payroll_month\`, \`payment_mode\`, \`reference_no\`, \`description\`, \`notes\`, \`receipt_url\`, \`submitted_by\`, \`submitted_at\`, \`approved_by\`, \`approved_at\`, \`expense_type\`, \`is_employee_claim\`, \`status\`, \`employee_id\`, \`employee_name\`, \`gst_amount\`, \`itc_eligible\`, \`bank_account_id\`, \`expense_account_id\`, \`journal_entry_id\`, \`approval_journal_entry_id\`, \`settlement_method\`, \`paid_at\`, \`paid_by\`, \`approval_history_json\`, \`rejection_reason\`, \`tally_sync_status\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, '', 'NOT SYNCED')
         ON DUPLICATE KEY UPDATE
           \`project_id\` = VALUES(\`project_id\`), \`project_code\` = VALUES(\`project_code\`),
           \`vendor_id\` = VALUES(\`vendor_id\`), \`vendor_name\` = VALUES(\`vendor_name\`),
           \`creditor_id\` = VALUES(\`creditor_id\`), \`creditor_name\` = VALUES(\`creditor_name\`),
           \`category\` = VALUES(\`category\`),
           \`amount\` = VALUES(\`amount\`), \`tds_percentage\` = VALUES(\`tds_percentage\`),
           \`tds_amount\` = VALUES(\`tds_amount\`), \`net_payable\` = VALUES(\`net_payable\`),
           \`expense_date\` = VALUES(\`expense_date\`), \`payroll_month\` = VALUES(\`payroll_month\`), \`payment_mode\` = VALUES(\`payment_mode\`),
           \`reference_no\` = VALUES(\`reference_no\`), \`description\` = VALUES(\`description\`), \`notes\` = VALUES(\`notes\`), \`receipt_url\` = VALUES(\`receipt_url\`),
           \`submitted_by\` = COALESCE(NULLIF(\`submitted_by\`, ''), VALUES(\`submitted_by\`)),
           \`submitted_at\` = COALESCE(NULLIF(\`submitted_at\`, ''), VALUES(\`submitted_at\`)),
           \`approved_by\` = VALUES(\`approved_by\`), \`approved_at\` = VALUES(\`approved_at\`),
           \`expense_type\` = VALUES(\`expense_type\`), \`is_employee_claim\` = VALUES(\`is_employee_claim\`), \`status\` = VALUES(\`status\`),
           \`employee_id\` = VALUES(\`employee_id\`), \`employee_name\` = VALUES(\`employee_name\`),
           \`gst_amount\` = VALUES(\`gst_amount\`), \`itc_eligible\` = VALUES(\`itc_eligible\`),
           \`bank_account_id\` = VALUES(\`bank_account_id\`), \`expense_account_id\` = VALUES(\`expense_account_id\`),
           \`journal_entry_id\` = '', \`approval_journal_entry_id\` = VALUES(\`approval_journal_entry_id\`),
           \`settlement_method\` = VALUES(\`settlement_method\`), \`paid_at\` = VALUES(\`paid_at\`), \`paid_by\` = VALUES(\`paid_by\`),
           \`approval_history_json\` = VALUES(\`approval_history_json\`), \`rejection_reason\` = ''`,
        [
          id, expNo, data.projectId || '', data.projectCode || '',
          vendorId, storedVendorName, creditorId, creditorName,
          resolvedCategory, amount, tdsPercentage, tdsAmount, netPayable,
          expDate, payrollMonth, resolvedPaymentMode,
          resolvedReferenceNo, resolvedDescription, data.notes || '', data.receiptUrl || '',
          submittedByVal, submittedAtVal, approvedByValue, approvedAtValue,
          expenseType, isEmployeeClaimFlag, status, resolvedEmployeeId || '', employeeName,
          gstAmount, itcEligible ? 1 : 0, initialBankAccountId, expenseAccountId,
          approvalJournalToPersist, settlementMethod, paidAtValue, paidByValue, JSON.stringify(history)
        ]
      );

      let newJournalEntryId = '';
      if (shouldPayNow && selectedBank) {
        const bank = selectedBank;
        const oldExpDate = existing ? (toSqlDate(existing.expense_date) || todaySql()) : expDate;
        const postDate = wasPaidOrPosted
          ? ((prevJeDate && expDate === oldExpDate) ? prevJeDate : expDate)
          : requestedPaidDate;
        const isItc = Boolean(itcEligible && gstAmount > 0 && gstAmount < amount);
        const netExp = isItc ? round2(amount - gstAmount) : amount;
        const isCashBank = (await this.getRegisterBaseBehavior(conn, bank.account_type)) === 'CASH';
        const bankCoaId = bank.coa_account_id || (isCashBank ? settings.default_cash_account_id : settings.default_bank_account_id);

        let partyType = 'VENDOR';
        let partyId = vendorId;
        let partyName = storedVendorName;
        if (resolvedEmployeeId || (requiresEmployee && employeeName)) {
          partyType = 'EMPLOYEE';
          partyId = resolvedEmployeeId;
          partyName = employeeName || storedVendorName || 'Employee';
        } else if (creditorId && !vendorId) {
          partyType = 'CREDITOR';
          partyId = creditorId;
          partyName = creditorName || storedVendorName || 'Creditor';
        } else if (creditorId && creditorName) {
          partyType = 'CREDITOR';
          partyId = creditorId;
          partyName = creditorName;
        }

        const descPrefix = resolvedCategory && resolvedCategory !== 'General Expense' ? resolvedCategory : 'Expense';
        const jLines: any[] = [
          {
            accountId: expenseAccountId,
            description: `${descPrefix} - ${partyName}`,
            projectId: data.projectId || '',
            partyType,
            partyId,
            partyName,
            debit: netExp,
            credit: 0
          }
        ];
        if (isItc) {
          jLines.push({
            accountId: settings.default_input_gst_account_id || 'acc-1150',
            description: `Input GST Credit - ${expNo}`,
            projectId: data.projectId || '',
            debit: gstAmount,
            credit: 0
          });
        }
        if (netPayable > 0) {
          jLines.push({
            accountId: bankCoaId,
            description: `Disbursed via ${bank.account_name}`,
            projectId: data.projectId || '',
            partyType,
            partyId,
            partyName,
            bankAccountId: bank.id,
            debit: 0,
            credit: netPayable
          });
        }
        if (tdsAmount > 0) {
          jLines.push({
            accountId: settings.default_tds_account_id || 'acc-2150',
            description: `TDS Deducted${tdsPercentage > 0 ? ` (${tdsPercentage}%)` : ''} - ${expNo}`,
            projectId: data.projectId || '',
            partyType,
            partyId,
            partyName,
            debit: 0,
            credit: tdsAmount
          });
        }

        newJournalEntryId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: postDate,
            referenceType: 'EXPENSE_PAYMENT',
            referenceId: id,
            referenceNumber: expNo,
            narration: `Expense disbursement ${expNo} (${descPrefix})${tdsAmount > 0 ? ` | Net ₹${netPayable.toFixed(2)}, TDS ₹${tdsAmount.toFixed(2)}` : ''}`,
            status: 'POSTED',
            lines: jLines
          },
          actor
        );

        if (netPayable > 0) {
          await conn.query(
            'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
            [netPayable, bank.id]
          );
        }
        await conn.query(
          'UPDATE `solar_expenses` SET `bank_account_id` = ?, `journal_entry_id` = ?, `paid_at` = COALESCE(NULLIF(`paid_at`, ""), ?), `paid_by` = COALESCE(NULLIF(`paid_by`, ""), ?) WHERE `id` = ?',
          [bank.id, newJournalEntryId, nowIso, actorName, id]
        );

        if (tdsAmount > 0) {
          let pan = '';
          if (creditorId) {
            const [cPanRows]: any = await conn.query('SELECT `pan_number` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1', [creditorId]);
            pan = String(cPanRows?.[0]?.pan_number || '');
          }
          if (!pan && vendorId) {
            const [vPanRows]: any = await conn.query('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1', [vendorId]);
            pan = String(vPanRows?.[0]?.pan_number || '');
          }
          const effectiveRate = tdsPercentage > 0 ? tdsPercentage : round2((tdsAmount / Math.max(1, amount)) * 100);
          await conn.query(
            `INSERT INTO \`solar_acc_tds_entries\`
             (\`id\`, \`section\`, \`party_type\`, \`party_id\`, \`party_name\`, \`pan_number\`, \`source_type\`, \`source_id\`, \`source_number\`, \`deduction_date\`, \`gross_amount\`, \`tds_rate\`, \`tds_amount\`, \`status\`)
             VALUES (?, 'TDS-EXP', ?, ?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?, 'DEDUCTED')`,
            [
              `tds-${Date.now()}-${randHex(3)}`,
              partyType,
              partyId,
              partyName,
              pan,
              id,
              expNo,
              postDate,
              amount,
              effectiveRate,
              tdsAmount
            ]
          );
        }
      }

      const tdsNote = tdsAmount > 0 ? ` (TDS ₹${tdsAmount.toFixed(2)}, Net Payable ₹${netPayable.toFixed(2)})` : '';
      const bankNote = selectedBank ? ` [${selectedBank.account_name}]` : '';
      await this.logAudit(
        conn,
        actor,
        'EXPENSES',
        existing ? 'UPDATE_EXPENSE' : 'SAVE_EXPENSE',
        id,
        expNo,
        `${existing ? 'Updated' : 'Submitted'} ${expenseType} ${expNo} for ₹${amount.toFixed(2)}${tdsNote}${bankNote} (${status})`
      );
      await conn.commit();
      return {
        id,
        expenseNumber: expNo,
        status,
        bankAccountId: initialBankAccountId,
        bankAccountName: selectedBank?.account_name || '',
        tdsPercentage,
        tdsAmount,
        netPayable,
        journalEntryId: newJournalEntryId || undefined
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private parseJsonArraySafe(raw: any): any[] {
    if (Array.isArray(raw)) return raw;
    if (!raw || typeof raw !== 'string') return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private resolveEmployeeExpenseCoaId(category: string, explicitAccountId?: string): string {
    const exp = String(explicitAccountId || '').trim();
    if (exp) return exp;
    const catLower = String(category || '').toLowerCase();
    if (
      catLower.includes('office') ||
      catLower.includes('admin') ||
      catLower.includes('rent') ||
      catLower.includes('utilit') ||
      catLower.includes('internet') ||
      catLower.includes('stationery') ||
      catLower.includes('software') ||
      catLower.includes('printing') ||
      catLower.includes('courier')
    ) {
      return 'acc-5050';
    }
    if (
      catLower.includes('panel') ||
      catLower.includes('inverter') ||
      catLower.includes('cable') ||
      catLower.includes('material') ||
      catLower.includes('structure') ||
      catLower.includes('civil') ||
      catLower.includes('labor') ||
      catLower.includes('permit') ||
      catLower.includes('tool')
    ) {
      return 'acc-5020';
    }
    return 'acc-5040';
  }

  private buildHistoryEntry(
    action: string,
    actor: any,
    remarks = '',
    extra?: { settlementMethod?: string; journalEntryId?: string }
  ) {
    return {
      action,
      actorId: String(actor?.id || '').trim() || undefined,
      actorName: String(actor?.name || actor?.email || 'System').trim(),
      actorRole: String(actor?.role || '').trim() || undefined,
      timestamp: new Date().toISOString(),
      remarks: String(remarks || '').trim(),
      ...(extra?.settlementMethod ? { settlementMethod: extra.settlementMethod } : {}),
      ...(extra?.journalEntryId ? { journalEntryId: extra.journalEntryId } : {})
    };
  }

  public async deleteExpense(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    const filesToCleanup: string[] = [];
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE', [id]);
      const exp = rows?.[0];
      if (!exp) {
        throw createHttpError('Expense record not found.', 404);
      }

      const roleUpper = String(actor?.role || '').trim().toUpperCase();
      const isPrivileged = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper);
      if (!isPrivileged) {
        const callerEmp = await this.resolveEmployeeProfileForClaim(conn, actor);
        const expEmpId = String(exp.employee_id || '').trim();
        const ownerMatch = Boolean(expEmpId && callerEmp.aliasIds.includes(expEmpId));
        if (!ownerMatch) {
          throw createHttpError('Access denied: You can only delete your own pending or rejected expense claims.', 403);
        }
        if (!['PENDING_APPROVAL', 'REJECTED', 'DRAFT'].includes(String(exp.status || '').toUpperCase())) {
          throw createHttpError('Approved or settled expense claims cannot be deleted by employees.', 400);
        }
      }

      if (String(exp.settlement_method || '').toUpperCase() === 'PAYROLL' || String(exp.payslip_id || '').trim() !== '') {
        throw createHttpError(
          `Cannot delete expense claim because it is linked to Payslip ${exp.payslip_number || exp.payslip_id}. Remove it from the draft payslip first.`,
          400
        );
      }

      const expDate = toSqlDate(exp.expense_date) || todaySql();
      await this.assertNotLockedDate(conn, expDate);

      const [tdsRows]: any = await conn.query(
        "SELECT * FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ? FOR UPDATE",
        [id]
      );
      for (const t of tdsRows || []) {
        if (String(t.status || '').toUpperCase() === 'DEPOSITED') {
          throw createHttpError(
            `Cannot delete expense because deducted TDS has already been deposited via challan${t.challan_no ? ` (${t.challan_no})` : ''}.`,
            400
          );
        }
      }
      await conn.query(
        "DELETE FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ?",
        [id]
      );

      const [jeRows]: any = await conn.query(
        "SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR `id` = ? OR ((`reference_type` = 'EXPENSE_PAYMENT' OR `reference_type` = 'EXPENSE_ACCRUAL') AND `reference_id` = ?)) FOR UPDATE",
        [exp.journal_entry_id || '', exp.approval_journal_entry_id || '', id]
      );

      let removedJournal = false;
      for (const je of jeRows || []) {
        await this.assertNotLockedDate(conn, toSqlDate(je.entry_date) || expDate);
        if (je.status === 'POSTED') {
          const [jeLines]: any = await conn.query(
            'SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? FOR UPDATE',
            [je.id]
          );
          let restoredFromLines = false;
          for (const line of jeLines || []) {
            const lineBankId = String(line.bank_account_id || '').trim();
            if (lineBankId) {
              const restoreDelta = round2(Number(line.credit || 0) - Number(line.debit || 0));
              if (Math.abs(restoreDelta) > 0.001) {
                await conn.query(
                  'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
                  [restoreDelta, lineBankId]
                );
              }
              restoredFromLines = true;
            }
          }
          if (!restoredFromLines && exp.bank_account_id && je.id === exp.journal_entry_id) {
            const prevNet = round2(
              exp.net_payable !== undefined && exp.net_payable !== null
                ? Number(exp.net_payable)
                : Math.max(0, Number(exp.amount || 0) - Number(exp.tds_amount || 0))
            );
            if (prevNet > 0) {
              await conn.query(
                'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
                [prevNet, exp.bank_account_id]
              );
            }
          }
        }
        await conn.query('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [je.id]);
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [je.id]);
        removedJournal = true;
      }

      if (removedJournal) {
        await this.recalculateAccountBalances(conn);
      }

      const [attRows]: any = await conn.query('SELECT `file_path` FROM `solar_expense_attachments` WHERE `expense_id` = ?', [id]);
      for (const att of attRows || []) {
        if (att.file_path) filesToCleanup.push(String(att.file_path));
      }
      await conn.query('DELETE FROM `solar_expense_attachments` WHERE `expense_id` = ?', [id]);

      await conn.query('DELETE FROM `solar_expenses` WHERE `id` = ?', [id]);
      await this.logAudit(
        conn,
        actor,
        'EXPENSES',
        'DELETE_EXPENSE',
        id,
        exp.expense_number || id,
        `${removedJournal ? 'Deleted expense & reversed ledger entries for' : 'Deleted expense'} ${exp.expense_number || id} (₹${Number(exp.amount || 0).toFixed(2)})`
      );
      await conn.commit();

      const uploadsBase = path.resolve(process.cwd(), 'uploads');
      for (const relPath of filesToCleanup) {
        const resolved = path.resolve(uploadsBase, relPath);
        if (resolved.startsWith(uploadsBase + path.sep) && fs.existsSync(resolved)) {
          try { fs.unlinkSync(resolved); } catch {}
        }
      }
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async approveOrRejectExpense(
    pool: mysql.Pool,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    reason: string,
    actor: any
  ): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE', [id]);
      const exp = rows?.[0];
      if (!exp) throw createHttpError('Expense record not found.', 404);

      if (String(exp.status || '').toUpperCase() === 'PAID') {
        throw createHttpError('Paid expenses cannot be modified or rejected.', 400);
      }
      if (String(exp.settlement_method || '').toUpperCase() === 'PAYROLL' || String(exp.payslip_id || '').trim() !== '') {
        throw createHttpError(`Expense claim is already linked to Payslip ${exp.payslip_number || exp.payslip_id}.`, 400);
      }

      const cleanReason = String(reason || '').trim();
      if (decision === 'REJECTED' && cleanReason.length < 3) {
        throw createHttpError('Rejection remarks are mandatory (minimum 3 characters).', 400);
      }

      const expDate = toSqlDate(exp.expense_date) || todaySql();
      const actorName = String(actor?.name || actor?.email || 'Admin').trim();
      const nowIso = new Date().toISOString();
      const history = this.parseJsonArraySafe(exp.approval_history_json);
      const isEmployeeReimbursement =
        Boolean(Number(exp.is_employee_claim || 0)) ||
        String(exp.expense_type || '').toUpperCase() === 'REIMBURSEMENT' ||
        String(exp.employee_id || '').trim() !== '';

      if (decision === 'REJECTED') {
        // Reverse any prior unsettled accrual journal if one existed
        if (exp.approval_journal_entry_id) {
          const [accrualJes]: any = await conn.query(
            "SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? OR (`reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ?) FOR UPDATE",
            [exp.approval_journal_entry_id, id]
          );
          let removed = false;
          for (const je of accrualJes || []) {
            await this.assertNotLockedDate(conn, toSqlDate(je.entry_date) || expDate);
            await conn.query('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [je.id]);
            await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [je.id]);
            removed = true;
          }
          if (removed) await this.recalculateAccountBalances(conn);
        }

        history.push(this.buildHistoryEntry('REJECTED', actor, cleanReason));
        await conn.query(
          `UPDATE \`solar_expenses\`
           SET \`status\` = 'REJECTED',
               \`reviewed_by\` = ?, \`reviewed_at\` = ?,
               \`approved_by\` = '', \`approved_at\` = NULL,
               \`approval_journal_entry_id\` = '',
               \`rejection_reason\` = ?,
               \`approval_history_json\` = ?
           WHERE \`id\` = ?`,
          [actorName, nowIso, cleanReason, JSON.stringify(history), id]
        );
        await this.logAudit(conn, actor, 'EXPENSES', 'REJECT_EXPENSE', id, exp.expense_number, `Rejected expense ${exp.expense_number}: ${cleanReason}`);
        await conn.commit();
        return { id, expenseNumber: exp.expense_number, status: 'REJECTED', rejectionReason: cleanReason };
      }

      // APPROVED
      await this.assertNotLockedDate(conn, expDate);
      let approvalJournalEntryId = String(exp.approval_journal_entry_id || '').trim();
      const amount = round2(Number(exp.amount || 0));
      const tdsAmount = round2(Math.max(0, Math.min(amount, Number(exp.tds_amount || 0))));
      const netPayable = round2(Math.max(0, amount - tdsAmount));
      const gst = round2(Number(exp.gst_amount || 0));
      const itc = Boolean(exp.itc_eligible && gst > 0 && gst < amount);
      const netExp = itc ? round2(amount - gst) : amount;
      const expAccId = this.resolveEmployeeExpenseCoaId(exp.category, exp.expense_account_id);

      if (isEmployeeReimbursement && amount > 0) {
        if (!approvalJournalEntryId) {
          const [existingAccrual]: any = await conn.query(
            "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ? LIMIT 1 FOR UPDATE",
            [id]
          );
          if (existingAccrual?.[0]?.id) {
            approvalJournalEntryId = String(existingAccrual[0].id);
          }
        }
        if (!approvalJournalEntryId) {
          const partyId = String(exp.employee_id || '').trim();
          const partyName = String(exp.employee_name || exp.vendor_name || 'Employee').trim();
          const jLines: any[] = [
            {
              accountId: expAccId,
              description: `${exp.category} - ${partyName}${exp.description ? ` (${String(exp.description).slice(0, 80)})` : ''}`,
              projectId: exp.project_id || '',
              partyType: 'EMPLOYEE',
              partyId,
              partyName,
              debit: netExp,
              credit: 0
            }
          ];
          if (itc) {
            jLines.push({
              accountId: settings.default_input_gst_account_id || 'acc-1150',
              description: `Input GST Credit - ${exp.expense_number}`,
              projectId: exp.project_id || '',
              debit: gst,
              credit: 0
            });
          }
          if (netPayable > 0) {
            jLines.push({
              accountId: 'acc-2200',
              description: `Employee Reimbursement Payable - ${partyName} (${exp.expense_number})`,
              projectId: exp.project_id || '',
              partyType: 'EMPLOYEE',
              partyId,
              partyName,
              debit: 0,
              credit: netPayable
            });
          }
          if (tdsAmount > 0) {
            jLines.push({
              accountId: settings.default_tds_account_id || 'acc-2150',
              description: `TDS Payable - ${exp.expense_number}`,
              projectId: exp.project_id || '',
              partyType: 'EMPLOYEE',
              partyId,
              partyName,
              debit: 0,
              credit: tdsAmount
            });
          }
          approvalJournalEntryId = await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: expDate,
              referenceType: 'EXPENSE_ACCRUAL',
              referenceId: exp.id,
              referenceNumber: exp.expense_number,
              narration: `Approved employee expense claim ${exp.expense_number} (${partyName} · ${exp.category})`,
              status: 'POSTED',
              lines: jLines
            },
            actor
          );
        }
      }

      if (String(exp.status || '').toUpperCase() !== 'APPROVED') {
        history.push(
          this.buildHistoryEntry('APPROVED', actor, cleanReason || 'Verified and approved for reimbursement', {
            journalEntryId: approvalJournalEntryId || undefined
          })
        );
      }

      await conn.query(
        `UPDATE \`solar_expenses\`
         SET \`status\` = 'APPROVED',
             \`expense_account_id\` = ?,
             \`approval_journal_entry_id\` = ?,
             \`approved_by\` = ?, \`approved_at\` = ?,
             \`reviewed_by\` = ?, \`reviewed_at\` = ?,
             \`rejection_reason\` = '',
             \`approval_history_json\` = ?
         WHERE \`id\` = ?`,
        [expAccId, approvalJournalEntryId, actorName, nowIso, actorName, nowIso, JSON.stringify(history), id]
      );

      await this.logAudit(
        conn,
        actor,
        'EXPENSES',
        'APPROVE_EXPENSE',
        id,
        exp.expense_number,
        `Approved expense ${exp.expense_number} (₹${amount.toFixed(2)})${approvalJournalEntryId ? ` · Posted accrual journal ${approvalJournalEntryId}` : ''}`
      );
      await conn.commit();
      return {
        id,
        expenseNumber: exp.expense_number,
        status: 'APPROVED',
        approvalJournalEntryId: approvalJournalEntryId || undefined
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async payExpense(pool: mysql.Pool, id: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE', [id]);
      const exp = rows?.[0];
      if (!exp) throw createHttpError('Expense record not found.', 404);
      if (String(exp.settlement_method || '').toUpperCase() === 'PAYROLL' || String(exp.payslip_id || '').trim() !== '') {
        throw createHttpError(
          `This expense claim is already included in Payslip ${exp.payslip_number || exp.payslip_id} and cannot be reimbursed separately.`,
          400
        );
      }
      if (exp.status === 'PAID' && exp.journal_entry_id) {
        throw createHttpError('This expense has already been paid and posted to the ledger.', 400);
      }
      if (exp.status === 'REJECTED') {
        throw createHttpError('Rejected expenses cannot be disbursed.', 400);
      }
      if (
        (Boolean(Number(exp.is_employee_claim || 0)) || String(exp.expense_type || '').toUpperCase() === 'REIMBURSEMENT') &&
        String(exp.status || '').toUpperCase() === 'PENDING_APPROVAL'
      ) {
        throw createHttpError('Employee expense claim must be approved before reimbursement payment.', 400);
      }

      const payDate = toSqlDate(payload.paidDate) || toSqlDate(exp.expense_date) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const bankId = String(payload.bankAccountId || exp.bank_account_id || '').trim();
      if (!bankId) {
        throw createHttpError('Please select a Cash or Bank account to disburse this expense.', 400);
      }
      const [bankRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1 FOR UPDATE', [bankId]);
      const bank = bankRows?.[0];
      if (!bank) throw createHttpError('Selected Cash/Bank account was not found.', 400);
      if (Number(bank.is_active ?? 1) === 0) {
        throw createHttpError('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
      }

      const [dupPaymentJeRows]: any = await conn.query(
        "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ? LIMIT 1 FOR UPDATE",
        [exp.id]
      );
      if (dupPaymentJeRows?.length) {
        throw createHttpError('This expense already has a posted payment entry in the general ledger.', 400);
      }

      const amount = round2(Number(exp.amount || 0));
      const tdsAmount = round2(Math.max(0, Math.min(amount, Number(exp.tds_amount || 0))));
      const netPayable = round2(Math.max(0, amount - tdsAmount));
      const tdsPercentage = round2(Number(exp.tds_percentage || 0));

      const gst = round2(Number(exp.gst_amount || 0));
      const itc = Boolean(exp.itc_eligible && gst > 0 && gst < amount);
      const netExp = itc ? round2(amount - gst) : amount;
      const expAccId = exp.expense_account_id || this.resolveEmployeeExpenseCoaId(exp.category, settings.default_cogs_account_id || 'acc-5040');
      const isCashBank = (await this.getRegisterBaseBehavior(conn, bank.account_type)) === 'CASH';
      const bankCoaId = bank.coa_account_id || (isCashBank ? settings.default_cash_account_id : settings.default_bank_account_id);

      let partyType = 'VENDOR';
      let partyId = String(exp.vendor_id || '').trim();
      let partyName = String(exp.vendor_name || exp.creditor_name || 'General Expense').trim();
      if (exp.employee_id) {
        partyType = 'EMPLOYEE';
        partyId = String(exp.employee_id).trim();
        partyName = String(exp.employee_name || exp.vendor_name || 'Employee').trim();
      } else if (exp.creditor_id && !exp.vendor_id) {
        partyType = 'CREDITOR';
        partyId = String(exp.creditor_id).trim();
        partyName = String(exp.creditor_name || exp.vendor_name || 'Creditor').trim();
      } else if (exp.creditor_id && exp.creditor_name) {
        partyType = 'CREDITOR';
        partyId = String(exp.creditor_id).trim();
        partyName = String(exp.creditor_name).trim();
      }

      const hasAccrualJournal = Boolean(String(exp.approval_journal_entry_id || '').trim());
      const jLines: any[] = [];
      if (hasAccrualJournal) {
        // Expense was already debited and acc-2200 was credited at Approval -> clear acc-2200 now without double-debiting Expense
        if (netPayable > 0) {
          jLines.push({
            accountId: 'acc-2200',
            description: `Reimbursement Payable Cleared - ${partyName} (${exp.expense_number})`,
            projectId: exp.project_id || '',
            partyType,
            partyId,
            partyName,
            debit: netPayable,
            credit: 0
          });
          jLines.push({
            accountId: bankCoaId,
            description: `Reimbursed via ${bank.account_name}`,
            projectId: exp.project_id || '',
            partyType,
            partyId,
            partyName,
            bankAccountId: bank.id,
            debit: 0,
            credit: netPayable
          });
        }
      } else {
        jLines.push({
          accountId: expAccId,
          description: `${exp.category} - ${partyName}`,
          projectId: exp.project_id || '',
          partyType,
          partyId,
          partyName,
          debit: netExp,
          credit: 0
        });
        if (itc) {
          jLines.push({
            accountId: settings.default_input_gst_account_id || 'acc-1150',
            description: `Input GST Credit - ${exp.expense_number}`,
            projectId: exp.project_id || '',
            debit: gst,
            credit: 0
          });
        }
        if (netPayable > 0) {
          jLines.push({
            accountId: bankCoaId,
            description: `Disbursed via ${bank.account_name}`,
            projectId: exp.project_id || '',
            bankAccountId: bank.id,
            debit: 0,
            credit: netPayable
          });
        }
        if (tdsAmount > 0) {
          jLines.push({
            accountId: settings.default_tds_account_id || 'acc-2150',
            description: `TDS Deducted${tdsPercentage > 0 ? ` (${tdsPercentage}%)` : ''} - ${exp.expense_number}`,
            projectId: exp.project_id || '',
            partyType,
            partyId,
            partyName,
            debit: 0,
            credit: tdsAmount
          });
        }
      }

      const journalEntryId = jLines.length >= 2
        ? await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: payDate,
              referenceType: 'EXPENSE_PAYMENT',
              referenceId: exp.id,
              referenceNumber: exp.expense_number,
              narration: `${hasAccrualJournal ? 'Employee reimbursement payout' : 'Expense disbursement'} ${exp.expense_number} (${exp.category})${tdsAmount > 0 ? ` | Net ₹${netPayable.toFixed(2)}, TDS ₹${tdsAmount.toFixed(2)}` : ''}`,
              status: 'POSTED',
              lines: jLines
            },
            actor
          )
        : '';

      if (netPayable > 0) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
          [netPayable, bank.id]
        );
      }

      const actorName = String(actor?.name || 'Admin');
      const history = this.parseJsonArraySafe(exp.approval_history_json);
      history.push(
        this.buildHistoryEntry('PAID', actor, `Reimbursed via ${bank.account_name}${payload.referenceNo ? ` (Ref: ${payload.referenceNo})` : ''}`, {
          settlementMethod: 'SEPARATE_PAYMENT',
          journalEntryId: journalEntryId || undefined
        })
      );

      await conn.query(
        `UPDATE \`solar_expenses\`
         SET \`status\` = 'PAID',
             \`settlement_method\` = 'SEPARATE_PAYMENT',
             \`net_payable\` = ?,
             \`bank_account_id\` = ?,
             \`payment_mode\` = ?,
             \`reference_no\` = COALESCE(NULLIF(?, ''), \`reference_no\`),
             \`journal_entry_id\` = ?,
             \`paid_at\` = ?,
             \`paid_by\` = ?,
             \`approved_by\` = COALESCE(NULLIF(\`approved_by\`, ''), ?),
             \`approval_history_json\` = ?
         WHERE \`id\` = ?`,
        [
          netPayable,
          bank.id,
          String(payload.paymentMode || bank.account_name || exp.payment_mode || 'Bank Payment'),
          String(payload.referenceNo || '').trim(),
          journalEntryId,
          new Date().toISOString(),
          actorName,
          actorName,
          JSON.stringify(history),
          id
        ]
      );

      if (tdsAmount > 0 && !hasAccrualJournal) {
        let pan = '';
        if (exp.creditor_id) {
          const [cPanRows]: any = await conn.query('SELECT `pan_number` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1', [exp.creditor_id]);
          pan = String(cPanRows?.[0]?.pan_number || '');
        }
        if (!pan && exp.vendor_id) {
          const [vPanRows]: any = await conn.query('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1', [exp.vendor_id]);
          pan = String(vPanRows?.[0]?.pan_number || '');
        }
        const effectiveRate = tdsPercentage > 0 ? tdsPercentage : round2((tdsAmount / Math.max(1, amount)) * 100);
        await conn.query(
          `INSERT INTO \`solar_acc_tds_entries\`
           (\`id\`, \`section\`, \`party_type\`, \`party_id\`, \`party_name\`, \`pan_number\`, \`source_type\`, \`source_id\`, \`source_number\`, \`deduction_date\`, \`gross_amount\`, \`tds_rate\`, \`tds_amount\`, \`status\`)
           VALUES (?, 'TDS-EXP', ?, ?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?, 'DEDUCTED')`,
          [
            `tds-${Date.now()}-${randHex(3)}`,
            partyType,
            partyId,
            partyName,
            pan,
            exp.id,
            exp.expense_number,
            payDate,
            amount,
            effectiveRate,
            tdsAmount
          ]
        );
      }

      await this.logAudit(
        conn,
        actor,
        'EXPENSES',
        'PAY_EXPENSE',
        id,
        exp.expense_number,
        `Disbursed ₹${netPayable.toFixed(2)}${tdsAmount > 0 ? ` (TDS ₹${tdsAmount.toFixed(2)})` : ''} for ${exp.expense_number} via ${bank.account_name}`
      );
      await conn.commit();
      return {
        id,
        status: 'PAID',
        bankAccountId: bank.id,
        bankAccountName: bank.account_name,
        netPayable,
        tdsAmount,
        journalEntryId
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async depositTdsEntry(pool: mysql.Pool, id: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_tds_entries` WHERE `id` = ? LIMIT 1', [id]);
      const tds = rows?.[0];
      if (!tds) throw new Error('TDS entry not found.');
      if (tds.status === 'DEPOSITED') throw new Error('TDS challan is already deposited.');

      const depositDate = toSqlDate(payload.depositDate) || todaySql();
      await this.assertNotLockedDate(conn, depositDate);

      const bankId = payload.bankAccountId || 'bank-main-current';
      const [bankRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [bankId]);
      const bank = bankRows?.[0];
      if (!bank) throw new Error('Select a valid Cash/Bank account for TDS challan payment.');

      const amount = round2(Number(tds.tds_amount || 0));
      const bankCoaId = bank.coa_account_id || settings.default_bank_account_id || 'acc-1020';

      const jeId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: depositDate,
          referenceType: 'TDS_CHALLAN',
          referenceId: tds.id,
          referenceNumber: payload.challanNo || tds.source_number,
          narration: `TDS Sec ${tds.section} Challan Deposit (${payload.challanNo || 'Challan'}) for ${tds.party_name}`,
          status: 'POSTED',
          lines: [
            { accountId: settings.default_tds_account_id || 'acc-2150', description: `TDS Sec ${tds.section} remittance`, debit: amount, credit: 0 },
            { accountId: bankCoaId, description: `Challan ${payload.challanNo || ''} via ${bank.account_name}`, bankAccountId: bank.id, debit: 0, credit: amount }
          ]
        },
        actor
      );

      await conn.query('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?', [amount, bank.id]);
      await conn.query(
        'UPDATE `solar_acc_tds_entries` SET `status` = ?, `challan_no` = ?, `bsr_code` = ?, `deposit_date` = ? WHERE `id` = ?',
        ['DEPOSITED', payload.challanNo || '', payload.bsrCode || '', depositDate, id]
      );
      await this.logAudit(conn, actor, 'GST_TAX', 'DEPOSIT_TDS', id, payload.challanNo || tds.id, `Deposited TDS Sec ${tds.section} ₹${amount.toFixed(2)}`);
      await conn.commit();
      return { id, status: 'DEPOSITED', journalEntryId: jeId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async generateEinvoiceIrn(pool: mysql.Pool, invoiceId: string, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1', [invoiceId]);
    const inv = rows?.[0];
    if (!inv) throw new Error('Sales invoice not found.');
    if (!inv.customer_gst || String(inv.customer_gst).trim().length < 15) {
      throw new Error('Valid 15-character Buyer GSTIN is mandatory for B2B E-Invoice IRN generation.');
    }

    const seed = `${inv.invoice_number}|${inv.customer_gst}|${inv.total_amount}|${inv.invoice_date}`;
    const irn = crypto.createHash('sha256').update(seed).digest('hex');
    const ackNo = `1126${Math.floor(1000000000 + Math.random() * 8999999999)}`;
    const ackDate = new Date().toISOString().replace('T', ' ').slice(0, 19);

    await pool.query(
      'UPDATE `solar_sales_invoices` SET `einvoice_irn` = ?, `einvoice_ack_no` = ?, `einvoice_ack_date` = ?, `einvoice_status` = ? WHERE `id` = ?',
      [irn, ackNo, ackDate, 'GENERATED', invoiceId]
    );
    await this.logAudit(pool, actor, 'GST_TAX', 'GENERATE_EINVOICE', invoiceId, inv.invoice_number, `Generated IRN ${irn.slice(0, 16)}... for ${inv.invoice_number}`);
    return { invoiceId, einvoiceIrn: irn, einvoiceAckNo: ackNo, einvoiceAckDate: ackDate, einvoiceStatus: 'GENERATED' };
  }

  public async saveBudget(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const id = data.id || `bud-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const allocatedAmount = round2(data.allocatedAmount || 0);
    if (!data.name || allocatedAmount <= 0) throw new Error('Budget name and positive allocation amount are required.');

    await pool.query(
      `INSERT INTO \`solar_acc_budgets\`
       (\`id\`, \`name\`, \`fiscal_year\`, \`period_type\`, \`period_label\`, \`department\`, \`category\`, \`project_id\`, \`project_title\`, \`account_id\`, \`allocated_amount\`, \`notes\`, \`status\`, \`created_by\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         \`name\` = VALUES(\`name\`), \`fiscal_year\` = VALUES(\`fiscal_year\`), \`period_type\` = VALUES(\`period_type\`),
         \`period_label\` = VALUES(\`period_label\`), \`department\` = VALUES(\`department\`), \`category\` = VALUES(\`category\`),
         \`project_id\` = VALUES(\`project_id\`), \`project_title\` = VALUES(\`project_title\`), \`account_id\` = VALUES(\`account_id\`),
         \`allocated_amount\` = VALUES(\`allocated_amount\`), \`notes\` = VALUES(\`notes\`), \`status\` = VALUES(\`status\`)`,
      [
        id, data.name, data.fiscalYear || '2026-27', data.periodType || 'ANNUAL', data.periodLabel || 'FY 2026-27',
        data.department || '', data.category || '', data.projectId || '', data.projectTitle || '',
        data.accountId || '', allocatedAmount, data.notes || '', data.status || 'ACTIVE', String(actor?.name || 'Admin')
      ]
    );
    await this.logAudit(pool, actor, 'BUDGETS', data.id ? 'UPDATE_BUDGET' : 'CREATE_BUDGET', id, data.name, `Saved budget "${data.name}" for ₹${allocatedAmount.toFixed(2)}`);
    return { id, allocatedAmount };
  }

  public async deleteBudget(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    await pool.query('DELETE FROM `solar_acc_budgets` WHERE `id` = ?', [id]);
    await this.logAudit(pool, actor, 'BUDGETS', 'DELETE_BUDGET', id, id, `Deleted budget ${id}`);
  }

  public async saveFixedAsset(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const id = data.id || `asset-${Date.now()}-${randHex(3)}`;
      const purchaseCost = round2(data.purchaseCost || 0);
      const salvageValue = round2(data.salvageValue || 0);
      const life = Math.max(1, Number(data.usefulLifeYears) || 5);
      if (!data.name || purchaseCost <= 0) throw new Error('Asset name and positive purchase cost are required.');
      if (salvageValue >= purchaseCost) throw new Error('Salvage value must be less than purchase cost.');

      const method = data.depreciationMethod === 'WDV' ? 'WDV' : 'SLM';
      const depRate = round2(data.depreciationRate || (method === 'SLM' ? (100 / life) : Math.min(60, (200 / life))));
      const purchaseDate = toSqlDate(data.purchaseDate) || todaySql();

      const [existingRows]: any = await conn.query('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1', [id]);
      const existing = existingRows?.[0];
      const assetCode = data.assetCode || existing?.asset_code || `AST-${purchaseDate.slice(0, 4)}-${randDigits(3)}`;
      const assetAccountId = data.assetAccountId || existing?.asset_account_id || 'acc-1500';
      const depExpenseAccountId = data.depExpenseAccountId || existing?.dep_expense_account_id || settings.default_dep_expense_account_id || 'acc-5060';
      let purchaseJournalId = existing?.purchase_journal_id || null;
      let paymentBankAccountId = existing?.payment_bank_account_id || '';

      const reqBankId = data.paymentBankAccountId || data.bankAccountId;
      if (!existing && data.postPurchaseJournal && reqBankId) {
        await this.assertNotLockedDate(conn, purchaseDate);
        const [bankRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [reqBankId]);
        const bank = bankRows?.[0];
        if (!bank) throw new Error('Selected payment bank account not found.');
        const isCashBank = (await this.getRegisterBaseBehavior(conn, bank.account_type)) === 'CASH';
        const bankCoa = bank.coa_account_id || (isCashBank ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020'));
        paymentBankAccountId = bank.id;

        purchaseJournalId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: purchaseDate,
            referenceType: 'ASSET_PURCHASE',
            referenceId: id,
            referenceNumber: assetCode,
            narration: `Capitalization of Fixed Asset ${assetCode} - ${data.name}`,
            status: 'POSTED',
            lines: [
              { accountId: assetAccountId, description: `Asset Acquisition: ${data.name}`, debit: purchaseCost, credit: 0 },
              { accountId: bankCoa, description: `Paid via ${bank.account_name}`, bankAccountId: bank.id, debit: 0, credit: purchaseCost }
            ]
          },
          actor
        );
        await conn.query('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?', [purchaseCost, bank.id]);
      }

      const accDep = existing ? Number(existing.accumulated_depreciation) : round2(data.accumulatedDepreciation || 0);
      const bookValue = existing ? Number(existing.book_value) : round2(Math.max(salvageValue, purchaseCost - accDep));

      await conn.query(
        `INSERT INTO \`solar_acc_fixed_assets\`
         (\`id\`, \`asset_code\`, \`name\`, \`category\`, \`purchase_date\`, \`vendor_name\`, \`purchase_cost\`, \`salvage_value\`, \`useful_life_years\`, \`depreciation_method\`, \`depreciation_rate\`, \`accumulated_depreciation\`, \`book_value\`, \`asset_account_id\`, \`dep_expense_account_id\`, \`location\`, \`custodian\`, \`status\`, \`purchase_journal_id\`, \`payment_bank_account_id\`, \`notes\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           \`name\` = VALUES(\`name\`), \`category\` = VALUES(\`category\`), \`vendor_name\` = VALUES(\`vendor_name\`),
           \`location\` = VALUES(\`location\`), \`custodian\` = VALUES(\`custodian\`), \`notes\` = VALUES(\`notes\`)`,
        [
          id, assetCode, data.name, data.category || 'Solar Equipment & Tools', purchaseDate,
          data.vendorName || '', purchaseCost, salvageValue, life, method, depRate, accDep, bookValue,
          assetAccountId, depExpenseAccountId, data.location || '', data.custodian || '', purchaseJournalId, paymentBankAccountId, data.notes || ''
        ]
      );

      await this.logAudit(conn, actor, 'ASSETS', existing ? 'UPDATE_ASSET' : 'CREATE_ASSET', id, assetCode, `Saved fixed asset ${assetCode} - ${data.name} (₹${purchaseCost.toFixed(2)})`);
      await conn.commit();
      return { id, assetCode, bookValue };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteFixedAsset(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1', [id]);
      const asset = rows?.[0];
      if (!asset) throw new Error('Fixed asset not found.');
      if (asset.status === 'DISPOSED') {
        throw new Error('Disposed assets cannot be deleted.');
      }
      const [depCntRows]: any = await conn.query('SELECT COUNT(*) AS cnt FROM `solar_acc_asset_depreciation` WHERE `asset_id` = ?', [id]);
      if (Number(depCntRows?.[0]?.cnt || 0) > 0 || Number(asset.accumulated_depreciation || 0) > 0) {
        throw new Error('Fixed assets with depreciation history cannot be deleted.');
      }
      const pDate = toSqlDate(asset.purchase_date) || todaySql();
      await this.assertNotLockedDate(conn, pDate);

      if (asset.purchase_journal_id) {
        if (asset.payment_bank_account_id) {
          await conn.query(
            'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
            [round2(Number(asset.purchase_cost || 0)), asset.payment_bank_account_id]
          );
        }
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [asset.purchase_journal_id]);
        await this.recalculateAccountBalances(conn);
      }

      await conn.query('DELETE FROM `solar_acc_fixed_assets` WHERE `id` = ?', [id]);
      await this.logAudit(conn, actor, 'ASSETS', 'DELETE_ASSET', id, asset.asset_code, `Deleted fixed asset ${asset.asset_code} - ${asset.name}`);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async runAssetDepreciation(pool: mysql.Pool, assetId: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1', [assetId]);
      const asset = rows?.[0];
      if (!asset) throw new Error('Fixed asset not found.');
      if (asset.status !== 'ACTIVE') throw new Error('Cannot depreciate a disposed asset.');

      const runDate = toSqlDate(payload.runDate) || todaySql();
      await this.assertNotLockedDate(conn, runDate);

      const openingBv = round2(Number(asset.book_value));
      const salvage = round2(Number(asset.salvage_value));
      const maxDepreciable = round2(Math.max(0, openingBv - salvage));
      if (maxDepreciable <= 0) {
        throw new Error('Asset has already depreciated down to its salvage value.');
      }

      const months = Math.max(1, Math.min(12, Number(payload.months) || 1));
      let calculatedDep = 0;
      if (payload.customAmount && Number(payload.customAmount) > 0) {
        calculatedDep = round2(payload.customAmount);
      } else if (asset.depreciation_method === 'WDV') {
        const annual = (openingBv * Number(asset.depreciation_rate || 20)) / 100;
        calculatedDep = round2((annual * months) / 12);
      } else {
        const annual = (Number(asset.purchase_cost) - salvage) / Math.max(1, Number(asset.useful_life_years));
        calculatedDep = round2((annual * months) / 12);
      }

      const depAmount = round2(Math.min(maxDepreciable, calculatedDep));
      if (depAmount <= 0) throw new Error('Calculated depreciation is zero.');

      const closingBv = round2(openingBv - depAmount);
      const newAccum = round2(Number(asset.accumulated_depreciation) + depAmount);
      const periodLabel = payload.periodLabel || `${runDate.slice(0, 7)} (${months}m)`;

      const journalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: runDate,
          referenceType: 'ASSET_DEPRECIATION',
          referenceId: asset.id,
          referenceNumber: asset.asset_code,
          narration: `Depreciation (${asset.depreciation_method}) for ${asset.asset_code} - ${asset.name} (${periodLabel})`,
          status: 'POSTED',
          lines: [
            {
              accountId: asset.dep_expense_account_id || settings.default_dep_expense_account_id || 'acc-5060',
              description: `Depreciation Expense - ${asset.name}`,
              debit: depAmount,
              credit: 0
            },
            {
              accountId: 'acc-1590',
              description: `Accumulated Depreciation - ${asset.asset_code}`,
              debit: 0,
              credit: depAmount
            }
          ]
        },
        actor
      );

      const logId = `adep-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      await conn.query(
        `INSERT INTO \`solar_acc_asset_depreciation\`
         (\`id\`, \`asset_id\`, \`period_label\`, \`run_date\`, \`opening_book_value\`, \`depreciation_amount\`, \`closing_book_value\`, \`journal_entry_id\`, \`run_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [logId, asset.id, periodLabel, runDate, openingBv, depAmount, closingBv, journalEntryId, String(actor?.name || 'Admin')]
      );

      await conn.query(
        'UPDATE `solar_acc_fixed_assets` SET `accumulated_depreciation` = ?, `book_value` = ?, `last_depreciation_date` = ? WHERE `id` = ?',
        [newAccum, closingBv, runDate, asset.id]
      );

      await this.logAudit(conn, actor, 'ASSETS', 'RUN_DEPRECIATION', asset.id, asset.asset_code, `Posted ₹${depAmount.toFixed(2)} depreciation on ${asset.asset_code} (${periodLabel})`);
      await conn.commit();
      return { id: logId, depreciationAmount: depAmount, closingBookValue: closingBv, journalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async disposeAsset(pool: mysql.Pool, assetId: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1', [assetId]);
      const asset = rows?.[0];
      if (!asset) throw new Error('Fixed asset not found.');
      if (asset.status === 'DISPOSED') throw new Error('Asset has already been disposed.');

      const disposalDate = toSqlDate(payload.disposalDate) || todaySql();
      await this.assertNotLockedDate(conn, disposalDate);

      const proceeds = round2(payload.disposalProceeds || 0);
      if (proceeds < 0) throw new Error('Disposal proceeds cannot be negative.');
      const cost = round2(Number(asset.purchase_cost));
      const accumDep = round2(Number(asset.accumulated_depreciation));
      const bookValue = round2(Number(asset.book_value));
      const gainLoss = round2(proceeds - bookValue); // positive = gain, negative = loss

      const lines: any[] = [];
      if (proceeds > 0) {
        const bankId = payload.bankAccountId || 'bank-main-current';
        const [bankRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [bankId]);
        const bank = bankRows?.[0];
        if (!bank) throw new Error('Valid bank account required to receive disposal proceeds.');
        const bankCoa = bank.coa_account_id || settings.default_bank_account_id || 'acc-1020';
        lines.push({ accountId: bankCoa, description: `Disposal proceeds for ${asset.asset_code}`, bankAccountId: bank.id, debit: proceeds, credit: 0 });
        await conn.query('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?', [proceeds, bank.id]);
      }

      if (accumDep > 0) {
        lines.push({ accountId: 'acc-1590', description: `Write off accumulated depreciation - ${asset.asset_code}`, debit: accumDep, credit: 0 });
      }

      if (gainLoss < 0) {
        lines.push({
          accountId: 'acc-5090',
          description: `Loss on disposal of ${asset.asset_code}`,
          debit: round2(Math.abs(gainLoss)),
          credit: 0
        });
      } else if (gainLoss > 0) {
        lines.push({
          accountId: settings.default_disposal_gain_loss_account_id || 'acc-4090',
          description: `Gain on disposal of ${asset.asset_code}`,
          debit: 0,
          credit: gainLoss
        });
      }

      lines.push({
        accountId: asset.asset_account_id || 'acc-1500',
        description: `Derecognize gross cost of ${asset.asset_code}`,
        debit: 0,
        credit: cost
      });

      const disposalJournalId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: disposalDate,
          referenceType: 'ASSET_DISPOSAL',
          referenceId: asset.id,
          referenceNumber: asset.asset_code,
          narration: `Disposal of Asset ${asset.asset_code} - ${asset.name} (${gainLoss >= 0 ? 'Gain' : 'Loss'} ₹${Math.abs(gainLoss).toFixed(2)})`,
          status: 'POSTED',
          lines
        },
        actor
      );

      await conn.query(
        'UPDATE `solar_acc_fixed_assets` SET `status` = ?, `book_value` = 0, `disposal_date` = ?, `disposal_proceeds` = ?, `disposal_gain_loss` = ?, `disposal_journal_id` = ? WHERE `id` = ?',
        ['DISPOSED', disposalDate, proceeds, gainLoss, disposalJournalId, asset.id]
      );

      await this.logAudit(conn, actor, 'ASSETS', 'DISPOSE_ASSET', asset.id, asset.asset_code, `Disposed ${asset.asset_code} for ₹${proceeds.toFixed(2)} (${gainLoss >= 0 ? 'Gain' : 'Loss'} ₹${Math.abs(gainLoss).toFixed(2)})`);
      await conn.commit();
      return { assetId: asset.id, disposalProceeds: proceeds, disposalGainLoss: gainLoss, disposalJournalId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async updateSettings(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    await pool.query(
      `UPDATE \`solar_acc_settings\` SET
        \`fiscal_year_start_month\` = ?, \`active_fiscal_year\` = ?, \`lock_date\` = ?,
        \`currency\` = ?, \`approval_threshold\` = ?, \`require_expense_approval\` = ?,
        \`auto_post_erp_vouchers\` = ?, \`journal_prefix\` = ?, \`bill_prefix\` = ?, \`voucher_prefix\` = ?,
        \`default_cash_account_id\` = ?, \`default_bank_account_id\` = ?, \`default_ar_account_id\` = ?,
        \`default_ap_account_id\` = ?, \`default_sales_account_id\` = ?, \`default_cogs_account_id\` = ?,
        \`default_output_gst_account_id\` = ?, \`default_input_gst_account_id\` = ?, \`default_tds_account_id\` = ?,
        \`default_payroll_account_id\` = ?, \`default_dep_expense_account_id\` = ?, \`default_disposal_gain_loss_account_id\` = ?,
        \`updated_by\` = ?
       WHERE \`id\` = 'default'`,
      [
        Number(data.fiscalYearStartMonth) || 4,
        data.activeFiscalYear || '2026-27',
        toSqlDate(data.lockDate),
        data.currency || 'INR',
        round2(data.approvalThreshold ?? 10000),
        data.requireExpenseApproval === false ? 0 : 1,
        data.autoPostErpVouchers === false ? 0 : 1,
        data.journalPrefix || 'JV-',
        data.billPrefix || 'BILL-',
        data.voucherPrefix || 'VOU-',
        data.defaultCashAccountId || 'acc-1010',
        data.defaultBankAccountId || 'acc-1020',
        data.defaultArAccountId || 'acc-1100',
        data.defaultApAccountId || 'acc-2010',
        data.defaultSalesAccountId || 'acc-4010',
        data.defaultCogsAccountId || 'acc-5010',
        data.defaultOutputGstAccountId || 'acc-2100',
        data.defaultInputGstAccountId || 'acc-1150',
        data.defaultTdsAccountId || 'acc-2150',
        data.defaultPayrollAccountId || 'acc-5030',
        data.defaultDepExpenseAccountId || 'acc-5060',
        data.defaultDisposalGain_lossAccountId || data.defaultDisposalGainLossAccountId || 'acc-4090',
        String(actor?.name || 'Admin')
      ]
    );
    await this.logAudit(pool, actor, 'SETTINGS', 'UPDATE_SETTINGS', 'default', data.activeFiscalYear || '2026-27', 'Updated Accounting & Finance settings');
    const ws = await this.getWorkspace(pool);
    return ws.settings;
  }

  public async syncErpVouchers(pool: mysql.Pool, actor: any): Promise<{ syncedCount: number; breakdown: Record<string, number> }> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    const breakdown: Record<string, number> = {
      salesInvoices: 0,
      vendorSalesInvoices: 0,
      customerReceipts: 0,
      vendorSalesReceipts: 0,
      expenses: 0,
      payslips: 0
    };
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const lockDate = toSqlDate(settings.lock_date);
      const safeDate = (d: any): string => {
        const sql = toSqlDate(d) || todaySql();
        if (lockDate && sql <= lockDate) return todaySql();
        return sql;
      };

      const [existingRefs]: any = await conn.query(
        "SELECT `reference_type`, `reference_id` FROM `solar_acc_journal_entries` WHERE `status` IN ('POSTED', 'REVERSED')"
      );
      const postedKeys = new Set<string>(
        (existingRefs || []).map((r: any) => `${r.reference_type}:${r.reference_id}`)
      );

      // 1. Sales Invoices (non-DRAFT, non-CANCELLED)
      const invCols = await this.getTableColumnsTx(conn, 'solar_sales_invoices');
      if (invCols) {
        const invConditions: string[] = [];
        if (invCols.has('payment_status')) {
          invConditions.push("COALESCE(NULLIF(UPPER(`payment_status`), ''), 'UNPAID') NOT IN ('DRAFT', 'CANCELLED')");
        }
        if (invCols.has('status')) {
          invConditions.push("COALESCE(NULLIF(UPPER(`status`), ''), 'ISSUED') NOT IN ('DRAFT', 'CANCELLED')");
        }
        const invWhere = invConditions.length > 0 ? `WHERE ${invConditions.join(' AND ')}` : '';
        const [invoices]: any = await conn.query(`SELECT * FROM \`solar_sales_invoices\` ${invWhere}`);
        for (const inv of invoices || []) {
          if (postedKeys.has(`SALES_INVOICE:${inv.id}`)) continue;
          const total = round2(Number(inv.total_amount || 0));
          const sub = round2(Number(inv.subtotal || 0));
          const gst = round2(Number(inv.gst_amount ?? inv.tax_amount ?? 0));
          if (total <= 0) continue;
          const revAmount = round2(total - gst > 0 ? total - gst : sub);
          const lines: any[] = [
            {
              accountId: settings.default_ar_account_id || 'acc-1100',
              description: `Sales Invoice ${inv.invoice_number} - ${inv.customer_name}`,
              projectId: inv.project_id || '',
              projectTitle: inv.project_title || '',
              partyType: 'CUSTOMER',
              partyId: inv.customer_id,
              partyName: inv.customer_name,
              debit: total,
              credit: 0
            },
            {
              accountId: settings.default_sales_account_id || 'acc-4010',
              description: `Solar EPC Revenue - ${inv.invoice_number}`,
              projectId: inv.project_id || '',
              projectTitle: inv.project_title || '',
              partyType: 'CUSTOMER',
              partyId: inv.customer_id,
              partyName: inv.customer_name,
              debit: 0,
              credit: revAmount
            }
          ];
          if (round2(total - revAmount) > 0) {
            lines.push({
              accountId: settings.default_output_gst_account_id || 'acc-2100',
              description: `Output GST - ${inv.invoice_number}`,
              projectId: inv.project_id || '',
              debit: 0,
              credit: round2(total - revAmount)
            });
          }
          await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: safeDate(inv.invoice_date),
              referenceType: 'SALES_INVOICE',
              referenceId: inv.id,
              referenceNumber: inv.invoice_number,
              narration: `Sales Invoice ${inv.invoice_number} (${inv.customer_name})`,
              status: 'POSTED',
              lines
            },
            actor
          );
          postedKeys.add(`SALES_INVOICE:${inv.id}`);
          breakdown.salesInvoices++;
        }
      }

      // 2. Vendor Sales Invoices (non-DRAFT, non-CANCELLED) - consolidated single pass
      const vsiCols = await this.getTableColumnsTx(conn, 'solar_vendor_sales_invoices');
      if (vsiCols) {
        const vsiConditions: string[] = [];
        if (vsiCols.has('status')) {
          vsiConditions.push("COALESCE(NULLIF(UPPER(`status`), ''), 'ISSUED') NOT IN ('DRAFT', 'CANCELLED')");
        }
        if (vsiCols.has('payment_status')) {
          vsiConditions.push("COALESCE(NULLIF(UPPER(`payment_status`), ''), 'UNPAID') NOT IN ('DRAFT', 'CANCELLED')");
        }
        const vsiWhere = vsiConditions.length > 0 ? `WHERE ${vsiConditions.join(' AND ')}` : '';
        const [vsInvoices]: any = await conn.query(`SELECT * FROM \`solar_vendor_sales_invoices\` ${vsiWhere}`);
        for (const vsi of vsInvoices || []) {
          if (postedKeys.has(`VENDOR_SALES_INVOICE:${vsi.id}`)) continue;
          const jeId = await this.ensureVendorSalesInvoiceJournalTx(conn, vsi, settings, actor);
          if (jeId) {
            postedKeys.add(`VENDOR_SALES_INVOICE:${vsi.id}`);
            breakdown.vendorSalesInvoices++;
          }
        }
      }

      // 3. Customer Receipts (PAID without journal_entry_id)
      const payCols = await this.getTableColumnsTx(conn, 'solar_payments');
      if (payCols) {
        const payConditions: string[] = [];
        if (payCols.has('status') && payCols.has('payment_status')) {
          payConditions.push("(`status` = 'PAID' OR `payment_status` = 'PAID')");
        } else if (payCols.has('status')) {
          payConditions.push("`status` = 'PAID'");
        } else if (payCols.has('payment_status')) {
          payConditions.push("`payment_status` = 'PAID'");
        }
        if (payCols.has('journal_entry_id')) {
          payConditions.push("(`journal_entry_id` IS NULL OR `journal_entry_id` = '')");
        }
        const payWhere = payConditions.length > 0 ? `WHERE ${payConditions.join(' AND ')}` : '';
        const [payments]: any = await conn.query(`SELECT * FROM \`solar_payments\` ${payWhere}`);
        for (const p of payments || []) {
          if (postedKeys.has(`CUSTOMER_RECEIPT:${p.id}`)) continue;
          const amt = round2(Number(p.amount || 0));
          if (amt <= 0) continue;
          const isCash = String(p.payment_mode || '').toLowerCase().includes('cash');
          const bankCoa = p.bank_account_id
            ? await this.resolveBankCoaTx(conn, p.bank_account_id, settings)
            : (isCash ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020'));
          const jeId = await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: safeDate(p.paid_date || p.due_date),
              referenceType: 'CUSTOMER_RECEIPT',
              referenceId: p.id,
              referenceNumber: p.receipt_number,
              narration: `Receipt ${p.receipt_number} from ${p.customer_name}`,
              status: 'POSTED',
              lines: [
                { accountId: bankCoa, description: p.payment_mode || 'Receipt', projectId: p.project_id || '', partyType: 'CUSTOMER', partyId: p.customer_id || '', partyName: p.customer_name, bankAccountId: p.bank_account_id || '', debit: amt, credit: 0 },
                { accountId: settings.default_ar_account_id || 'acc-1100', description: p.milestone || 'Customer Receipt', projectId: p.project_id || '', partyType: 'CUSTOMER', partyId: p.customer_id || '', partyName: p.customer_name, debit: 0, credit: amt }
              ]
            },
            actor
          );
          if (payCols.has('journal_entry_id')) {
            await conn.query('UPDATE `solar_payments` SET `journal_entry_id` = ? WHERE `id` = ?', [jeId, p.id]);
          }
          postedKeys.add(`CUSTOMER_RECEIPT:${p.id}`);
          breakdown.customerReceipts++;
        }
      }

      // 4. Vendor Sales Receipts without journal_entry_id - consolidated single pass
      const vsPayCols = await this.getTableColumnsTx(conn, 'solar_vendor_sales_payments');
      if (vsPayCols) {
        const vsPayWhere = vsPayCols.has('journal_entry_id')
          ? "WHERE (p.`journal_entry_id` IS NULL OR p.`journal_entry_id` = '')"
          : '';
        const vsJoin = vsiCols
          ? 'LEFT JOIN `solar_vendor_sales_invoices` v ON v.`id` = p.`invoice_id`'
          : '';
        const vsSelect = vsiCols ? 'p.*, v.`invoice_number`, v.`vendor_name`' : 'p.*';
        const [vsiPays]: any = await conn.query(
          `SELECT ${vsSelect} FROM \`solar_vendor_sales_payments\` p ${vsJoin} ${vsPayWhere}`
        );
        for (const vp of vsiPays || []) {
          if (postedKeys.has(`VENDOR_SALES_RECEIPT:${vp.id}`)) continue;
          const amt = round2(Number(vp.amount || 0));
          if (amt <= 0) continue;
          const isCash = String(vp.payment_mode || '').toLowerCase().includes('cash');
          const bankCoa = vp.bank_account_id
            ? await this.resolveBankCoaTx(conn, vp.bank_account_id, settings)
            : (isCash ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020'));
          const jeId = await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: safeDate(vp.payment_date),
              referenceType: 'VENDOR_SALES_RECEIPT',
              referenceId: vp.id,
              referenceNumber: vp.invoice_number || vp.id,
              narration: `Vendor Sales Receipt from ${vp.vendor_name || vp.vendor_id || 'Vendor'} against ${vp.invoice_number || vp.invoice_id}`,
              status: 'POSTED',
              lines: [
                { accountId: bankCoa, description: vp.payment_mode || 'Vendor Sales Receipt', partyType: 'VENDOR', partyId: vp.vendor_id || '', partyName: vp.vendor_name || '', bankAccountId: vp.bank_account_id || '', debit: amt, credit: 0 },
                { accountId: settings.default_ar_account_id || 'acc-1100', description: `Receivable settlement - ${vp.invoice_number || vp.invoice_id || ''}`, partyType: 'VENDOR', partyId: vp.vendor_id || '', partyName: vp.vendor_name || '', debit: 0, credit: amt }
              ]
            },
            actor
          );
          if (vsPayCols.has('journal_entry_id')) {
            await conn.query('UPDATE `solar_vendor_sales_payments` SET `journal_entry_id` = ? WHERE `id` = ?', [jeId, vp.id]);
          }
          postedKeys.add(`VENDOR_SALES_RECEIPT:${vp.id}`);
          breakdown.vendorSalesReceipts++;
        }
      }

      // 5. Legacy/PAID Direct Expenses without journal_entry_id (skip payroll-settled claims; handle pre-accrued claims)
      const expCols = await this.getTableColumnsTx(conn, 'solar_expenses');
      if (expCols) {
        const expConditions: string[] = [];
        if (expCols.has('status')) {
          expConditions.push("(`status` IS NULL OR `status` = '' OR `status` = 'PAID')");
        }
        if (expCols.has('journal_entry_id')) {
          expConditions.push("(`journal_entry_id` IS NULL OR `journal_entry_id` = '')");
        }
        if (expCols.has('settlement_method')) {
          expConditions.push("(`settlement_method` IS NULL OR `settlement_method` != 'PAYROLL')");
        }
        if (expCols.has('payslip_id')) {
          expConditions.push("(`payslip_id` IS NULL OR `payslip_id` = '')");
        }
        const expWhere = expConditions.length > 0 ? `WHERE ${expConditions.join(' AND ')}` : '';
        const [expenses]: any = await conn.query(`SELECT * FROM \`solar_expenses\` ${expWhere}`);
        for (const ex of expenses || []) {
          if (postedKeys.has(`EXPENSE_PAYMENT:${ex.id}`)) continue;
          const amt = round2(Number(ex.amount || 0));
          if (amt <= 0) continue;
          const tdsAmt = round2(Math.max(0, Math.min(amt, Number(ex.tds_amount || 0))));
          const netPay = round2(Math.max(0, amt - tdsAmt));
          const isCash = String(ex.payment_mode || '').toLowerCase().includes('cash');
          const bankCoa = ex.bank_account_id
            ? await this.resolveBankCoaTx(conn, ex.bank_account_id, settings)
            : (isCash ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020'));
          const partyType = ex.employee_id ? 'EMPLOYEE' : (ex.creditor_id && !ex.vendor_id ? 'CREDITOR' : 'VENDOR');
          const partyId = ex.employee_id || ex.creditor_id || ex.vendor_id || '';
          const partyName = ex.employee_name || ex.creditor_name || ex.vendor_name || '';
          const hasAccrual = Boolean(String(ex.approval_journal_entry_id || '').trim());
          const syncLines: any[] = hasAccrual
            ? [
                {
                  accountId: 'acc-2200',
                  description: `Reimbursement Liability Cleared - ${ex.expense_number}`,
                  projectId: ex.project_id || '',
                  partyType,
                  partyId,
                  partyName,
                  debit: netPay,
                  credit: 0
                }
              ]
            : [
                {
                  accountId: ex.expense_account_id || settings.default_cogs_account_id || 'acc-5040',
                  description: ex.category,
                  projectId: ex.project_id || '',
                  partyType,
                  partyId,
                  partyName,
                  debit: amt,
                  credit: 0
                }
              ];
          if (netPay > 0) {
            syncLines.push({
              accountId: bankCoa,
              description: ex.payment_mode || 'Bank Payment',
              projectId: ex.project_id || '',
              bankAccountId: ex.bank_account_id || '',
              debit: 0,
              credit: netPay
            });
          }
          if (!hasAccrual && tdsAmt > 0) {
            syncLines.push({
              accountId: settings.default_tds_account_id || 'acc-2150',
              description: `TDS Deducted - ${ex.expense_number}`,
              projectId: ex.project_id || '',
              partyType,
              partyId,
              partyName,
              debit: 0,
              credit: tdsAmt
            });
          }
          const jeId = await this.insertAndPostJournalTx(
            conn,
            {
              entryDate: safeDate(ex.expense_date),
              referenceType: 'EXPENSE_PAYMENT',
              referenceId: ex.id,
              referenceNumber: ex.expense_number,
              narration: `Expense ${ex.expense_number} - ${partyName || ex.vendor_name} (${ex.category})`,
              status: 'POSTED',
              lines: syncLines
            },
            actor
          );
          if (expCols.has('status') && expCols.has('journal_entry_id')) {
            await conn.query('UPDATE `solar_expenses` SET `status` = ?, `journal_entry_id` = ? WHERE `id` = ?', ['PAID', jeId, ex.id]);
          } else if (expCols.has('journal_entry_id')) {
            await conn.query('UPDATE `solar_expenses` SET `journal_entry_id` = ? WHERE `id` = ?', [jeId, ex.id]);
          }
          postedKeys.add(`EXPENSE_PAYMENT:${ex.id}`);
          breakdown.expenses++;
        }
      }

      // 6. Paid Payslips (splits accrued employee reimbursement liability acc-2200 from salary expense acc-5030 to prevent double counting)
      const psCols = await this.getTableColumnsTx(conn, 'solar_payslips');
      if (psCols) {
        const psConditions: string[] = [];
        if (psCols.has('payment_status') && psCols.has('status')) {
          psConditions.push("(`payment_status` = 'PAID' OR `status` = 'PAID')");
        } else if (psCols.has('payment_status')) {
          psConditions.push("`payment_status` = 'PAID'");
        } else if (psCols.has('status')) {
          psConditions.push("`status` = 'PAID'");
        }
        if (psCols.has('journal_entry_id')) {
          psConditions.push("(`journal_entry_id` IS NULL OR `journal_entry_id` = '')");
        }
        const psWhere = psConditions.length > 0 ? `WHERE ${psConditions.join(' AND ')}` : '';
        const [payslips]: any = await conn.query(`SELECT * FROM \`solar_payslips\` ${psWhere}`);
        for (const ps of payslips || []) {
          if (postedKeys.has(`PAYROLL:${ps.id}`)) continue;
          const jeId = await this.postPayrollJournalTx(conn, ps, settings, actor, psCols);
          if (jeId) {
            postedKeys.add(`PAYROLL:${ps.id}`);
            breakdown.payslips++;
          }
        }
      }

      const syncedCount =
        breakdown.salesInvoices +
        breakdown.vendorSalesInvoices +
        breakdown.customerReceipts +
        breakdown.vendorSalesReceipts +
        breakdown.expenses +
        breakdown.payslips;
      await this.logAudit(
        conn,
        actor,
        'LEDGER',
        'SYNC_ERP_VOUCHERS',
        'erp-sync',
        `${syncedCount} vouchers`,
        `Synced ${syncedCount} ERP vouchers into General Ledger`,
        breakdown
      );
      await conn.commit();
      return { syncedCount, breakdown };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // BANK ACCOUNTS PUBLIC LOOKUP (ALL INTERNAL ERP STAFF)
  // ==========================================================
  public async getBankAccounts(pool: mysql.Pool): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query(
      'SELECT * FROM `solar_acc_bank_accounts` WHERE `is_active` = 1 ORDER BY `is_primary` DESC, `account_name` ASC'
    );
    return (rows || []).map((b: any) => ({
      id: b.id,
      accountName: b.account_name,
      accountType: b.account_type || 'BANK',
      bankName: b.bank_name || '',
      accountNumber: b.account_number || '',
      ifscCode: b.ifsc_code || '',
      branch: b.branch || '',
      coaAccountId: b.coa_account_id || '',
      openingBalance: Number(b.opening_balance) || 0,
      currentBalance: Number(b.current_balance) || 0,
      isPrimary: Boolean(b.is_primary),
      isActive: b.is_active !== 0
    }));
  }

  public async searchBankAccounts(
    pool: mysql.Pool,
    options?: { q?: string; page?: number; limit?: number }
  ): Promise<{
    data: any[];
    pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
  }> {
    await this.ensureAccountingSchema(pool);
    const q = String(options?.q || '').trim();
    const page = Math.max(1, Math.floor(Number(options?.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(options?.limit) || 20)));
    const offset = (page - 1) * limit;

    const whereParts: string[] = ['`is_active` = 1'];
    const params: any[] = [];

    if (q) {
      const like = `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`;
      whereParts.push(`(
        LOWER(\`account_name\`) LIKE LOWER(?)
        OR LOWER(COALESCE(\`bank_name\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`account_number\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`ifsc_code\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`branch\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`account_type\`, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(\`id\`, '')) LIKE LOWER(?)
      )`);
      params.push(like, like, like, like, like, like, like);
    }

    const whereSql = `WHERE ${whereParts.join(' AND ')}`;
    const [countRows]: any = await pool.query(
      `SELECT COUNT(*) AS total FROM \`solar_acc_bank_accounts\` ${whereSql}`,
      params
    );
    const total = Number(countRows?.[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows]: any = await pool.query(
      `SELECT * FROM \`solar_acc_bank_accounts\` ${whereSql} ORDER BY \`is_primary\` DESC, CASE WHEN UPPER(\`account_type\`) = 'CASH' THEN 0 ELSE 1 END ASC, \`account_name\` ASC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const data = (rows || []).map((b: any) => ({
      id: b.id,
      accountName: b.account_name,
      accountType: b.account_type || 'BANK',
      bankName: b.bank_name || '',
      accountNumber: b.account_number || '',
      ifscCode: b.ifsc_code || '',
      branch: b.branch || '',
      coaAccountId: b.coa_account_id || '',
      openingBalance: Number(b.opening_balance) || 0,
      currentBalance: Number(b.current_balance) || 0,
      isPrimary: Boolean(b.is_primary),
      isActive: b.is_active !== 0
    }));

    return {
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: offset + data.length < total
      }
    };
  }

  private async resolveDefaultActiveBankAccountIdTx(
    conn: mysql.PoolConnection | mysql.Pool,
    preferredId?: string,
    paymentMode?: string
  ): Promise<string> {
    const clean = String(preferredId || '').trim();
    if (clean) return clean;
    const isCash = String(paymentMode || '').toLowerCase().includes('cash');
    const [rows]: any = await conn.query(
      `SELECT \`id\` FROM \`solar_acc_bank_accounts\`
       WHERE \`is_active\` = 1
       ORDER BY (CASE WHEN ? = 1 AND \`account_type\` = 'CASH' THEN 0 WHEN ? = 0 AND \`account_type\` = 'BANK' THEN 0 ELSE 1 END), \`is_primary\` DESC, \`id\` ASC
       LIMIT 1`,
      [isCash ? 1 : 0, isCash ? 1 : 0]
    );
    return rows?.[0]?.id ? String(rows[0].id) : '';
  }

  public async resolveBankAccountIdOrPrimary(
    pool: mysql.Pool,
    preferredId?: string,
    paymentMode?: string
  ): Promise<string> {
    await this.ensureAccountingSchema(pool);
    return await this.resolveDefaultActiveBankAccountIdTx(pool, preferredId, paymentMode);
  }

  private async resolveBankAccountTx(
    conn: mysql.PoolConnection,
    bankAccountId: string | undefined,
    settings: any,
    paymentMode?: string
  ): Promise<{ bank: any; coaId: string }> {
    const cleanId = String(bankAccountId || '').trim();
    if (!cleanId) {
      throw new Error('Please select a Cash/Bank account for this transaction.');
    }
    const [rows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [cleanId]);
    const bank = rows?.[0];
    if (!bank) {
      throw new Error('Selected Cash/Bank account was not found.');
    }
    if (bank.is_active === 0) {
      throw new Error(`Cash/Bank account "${bank.account_name}" is inactive.`);
    }
    const behav = await this.getRegisterBaseBehavior(conn, bank.account_type);
    const isCash = behav === 'CASH' || (behav !== 'OVERDRAFT' && String(paymentMode || '').toLowerCase().includes('cash'));
    const coaId = bank.coa_account_id || (isCash ? (settings.default_cash_account_id || 'acc-1010') : behav === 'OVERDRAFT' ? 'acc-2050' : (settings.default_bank_account_id || 'acc-1020'));
    return { bank, coaId };
  }

  private async resolveBankCoaTx(conn: mysql.PoolConnection, bankAccountId: string, settings: any): Promise<string> {
    const [rows]: any = await conn.query('SELECT `account_type`, `coa_account_id` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [bankAccountId]);
    const b = rows?.[0];
    if (!b) return settings.default_bank_account_id || 'acc-1020';
    if (b.coa_account_id) return b.coa_account_id;
    const behav = await this.getRegisterBaseBehavior(conn, b.account_type);
    return behav === 'CASH' ? (settings.default_cash_account_id || 'acc-1010') : behav === 'OVERDRAFT' ? 'acc-2050' : (settings.default_bank_account_id || 'acc-1020');
  }

  private async ensureSalesInvoiceJournalTx(conn: mysql.PoolConnection, inv: any, settings: any, actor: any): Promise<string | null> {
    const status = String(inv.payment_status || 'ISSUED').toUpperCase();
    if (status === 'DRAFT' || status === 'CANCELLED') return null;
    const total = round2(Number(inv.total_amount || 0));
    if (total <= 0) return null;

    const [existing]: any = await conn.query(
      "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'SALES_INVOICE' AND `reference_id` = ? AND `status` IN ('POSTED', 'REVERSED') LIMIT 1",
      [inv.id]
    );
    if (existing?.[0]?.id) return existing[0].id;

    const gst = round2(Number(inv.gst_amount || 0));
    const sub = round2(Number(inv.subtotal || 0));
    const revAmount = round2(total - gst > 0 ? total - gst : sub);
    const lines: any[] = [
      {
        accountId: settings.default_ar_account_id || 'acc-1100',
        description: `Sales Invoice ${inv.invoice_number} - ${inv.customer_name}`,
        projectId: inv.project_id || '',
        projectTitle: inv.project_title || '',
        partyType: 'CUSTOMER',
        partyId: inv.customer_id || '',
        partyName: inv.customer_name || '',
        debit: total,
        credit: 0
      },
      {
        accountId: settings.default_sales_account_id || 'acc-4010',
        description: `Solar EPC Revenue - ${inv.invoice_number}`,
        projectId: inv.project_id || '',
        projectTitle: inv.project_title || '',
        partyType: 'CUSTOMER',
        partyId: inv.customer_id || '',
        partyName: inv.customer_name || '',
        debit: 0,
        credit: revAmount
      }
    ];
    if (round2(total - revAmount) > 0) {
      lines.push({
        accountId: settings.default_output_gst_account_id || 'acc-2100',
        description: `Output GST - ${inv.invoice_number}`,
        projectId: inv.project_id || '',
        debit: 0,
        credit: round2(total - revAmount)
      });
    }
    const lockDate = toSqlDate(settings.lock_date);
    let entryDate = toSqlDate(inv.invoice_date) || todaySql();
    if (lockDate && entryDate <= lockDate) entryDate = todaySql();
    return await this.insertAndPostJournalTx(
      conn,
      {
        entryDate,
        referenceType: 'SALES_INVOICE',
        referenceId: inv.id,
        referenceNumber: inv.invoice_number,
        narration: `Sales Invoice ${inv.invoice_number} (${inv.customer_name})`,
        status: 'POSTED',
        lines
      },
      actor
    );
  }

  public async ensureSalesInvoiceJournal(pool: mysql.Pool, invoiceId: string, actor: any): Promise<string | null> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1', [invoiceId]);
      const inv = rows?.[0];
      if (!inv) {
        await conn.commit();
        return null;
      }
      const jeId = await this.ensureSalesInvoiceJournalTx(conn, inv, settings, actor);
      await conn.commit();
      return jeId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private async ensureVendorSalesInvoiceJournalTx(conn: mysql.PoolConnection, inv: any, settings: any, actor: any): Promise<string | null> {
    const status = String(inv.status || 'ISSUED').toUpperCase();
    if (status === 'DRAFT' || status === 'CANCELLED') return null;
    const total = round2(Number(inv.total_amount || 0));
    if (total <= 0) return null;

    const [existing]: any = await conn.query(
      "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'VENDOR_SALES_INVOICE' AND `reference_id` = ? AND `status` IN ('POSTED', 'REVERSED') LIMIT 1",
      [inv.id]
    );
    if (existing?.[0]?.id) return existing[0].id;

    const tax = round2(Number(inv.tax_amount ?? inv.gst_amount ?? 0));
    const revAmount = round2(total - tax > 0 ? total - tax : Number(inv.subtotal || total));
    const lines: any[] = [
      {
        accountId: settings.default_ar_account_id || 'acc-1100',
        description: `Vendor Sales Invoice ${inv.invoice_number} - ${inv.vendor_name}`,
        partyType: 'VENDOR',
        partyId: inv.vendor_id || '',
        partyName: inv.vendor_name || '',
        debit: total,
        credit: 0
      },
      {
        accountId: 'acc-4030',
        description: `Vendor Equipment Sales - ${inv.invoice_number}`,
        partyType: 'VENDOR',
        partyId: inv.vendor_id || '',
        partyName: inv.vendor_name || '',
        debit: 0,
        credit: revAmount
      }
    ];
    if (round2(total - revAmount) > 0) {
      lines.push({
        accountId: settings.default_output_gst_account_id || 'acc-2100',
        description: `Output GST - ${inv.invoice_number}`,
        partyType: 'VENDOR',
        partyId: inv.vendor_id || '',
        partyName: inv.vendor_name || '',
        debit: 0,
        credit: round2(total - revAmount)
      });
    }
    const lockDate = toSqlDate(settings.lock_date);
    let entryDate = toSqlDate(inv.invoice_date) || todaySql();
    if (lockDate && entryDate <= lockDate) entryDate = todaySql();
    return await this.insertAndPostJournalTx(
      conn,
      {
        entryDate,
        referenceType: 'VENDOR_SALES_INVOICE',
        referenceId: inv.id,
        referenceNumber: inv.invoice_number,
        narration: `Vendor Sales Invoice ${inv.invoice_number} (${inv.vendor_name})`,
        status: 'POSTED',
        lines
      },
      actor
    );
  }

  public async ensureVendorSalesInvoiceJournal(pool: mysql.Pool, invoiceId: string, actor: any): Promise<string | null> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const [rows]: any = await conn.query('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? LIMIT 1', [invoiceId]);
      const inv = rows?.[0];
      if (!inv) {
        await conn.commit();
        return null;
      }
      const jeId = await this.ensureVendorSalesInvoiceJournalTx(conn, inv, settings, actor);
      await conn.commit();
      return jeId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private async ensurePurchaseOrderBillTx(conn: mysql.PoolConnection, po: any, settings: any, actor: any): Promise<any> {
    const [existingRows]: any = await conn.query(
      'SELECT * FROM `solar_acc_vendor_bills` WHERE `po_id` = ? ORDER BY `created_at` ASC LIMIT 1',
      [po.id]
    );
    if (existingRows?.[0]) return existingRows[0];

    const totalAmount = round2(Number(po.total_amount || 0));
    const subtotal = round2(Number(po.subtotal || totalAmount));
    const gstAmount = round2(Number(po.gst_amount || 0));
    const cgstAmount = round2(gstAmount / 2);
    const sgstAmount = round2(gstAmount - cgstAmount);
    const billDate = toSqlDate(po.po_date) || todaySql();
    const dueDate = toSqlDate(po.payment_due_date || po.expected_delivery_date) || billDate;
    const lockDate = toSqlDate(settings.lock_date);
    const jeDate = lockDate && billDate <= lockDate ? todaySql() : billDate;

    const billId = `vbill-${Date.now()}-${randHex(3)}`;
    let billNumber = String(po.invoice_reference || po.po_number || billId).trim();
    const [dupBill]: any = await conn.query('SELECT `id` FROM `solar_acc_vendor_bills` WHERE `bill_number` = ? LIMIT 1', [billNumber]);
    if (dupBill?.length > 0) {
      billNumber = `${billNumber}-${randHex(2)}`;
    }

    const paidAmount = round2(Number(po.paid_amount || 0));
    const returnedAmount = round2(Number(po.returned_amount || 0));
    const refundedAmount = round2(Number(po.refunded_amount || 0));
    const netPaid = round2(Math.max(0, paidAmount - refundedAmount));
    const balanceAmount = round2(Math.max(0, totalAmount - returnedAmount - netPaid));
    const status = balanceAmount <= 0.01 && totalAmount > 0 ? 'PAID' : (netPaid > 0.01 ? 'PARTIAL' : 'OPEN');

    let journalEntryId = '';
    if (totalAmount > 0) {
      const expenseAccId = settings.default_cogs_account_id || 'acc-5010';
      const jLines: any[] = [];
      if (gstAmount > 0) {
        jLines.push({
          accountId: expenseAccId,
          description: `PO ${po.po_number} - Materials`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: subtotal,
          credit: 0
        });
        jLines.push({
          accountId: settings.default_input_gst_account_id || 'acc-1150',
          description: `Input GST ITC - PO ${po.po_number}`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: gstAmount,
          credit: 0
        });
      } else {
        jLines.push({
          accountId: expenseAccId,
          description: `PO ${po.po_number} - Materials`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: totalAmount,
          credit: 0
        });
      }
      jLines.push({
        accountId: settings.default_ap_account_id || 'acc-2010',
        description: `Payable to ${po.vendor_name} - PO ${po.po_number}`,
        projectId: po.project_id || '',
        projectTitle: po.project_title || '',
        partyType: 'VENDOR',
        partyId: po.vendor_id || '',
        partyName: po.vendor_name || '',
        debit: 0,
        credit: totalAmount
      });

      journalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: jeDate,
          referenceType: 'VENDOR_BILL',
          referenceId: billId,
          referenceNumber: billNumber,
          narration: `Purchase Order ${po.po_number} (${po.vendor_name})`,
          status: 'POSTED',
          lines: jLines
        },
        actor
      );
    }

    await conn.query(
      `INSERT INTO \`solar_acc_vendor_bills\`
       (\`id\`, \`bill_number\`, \`vendor_id\`, \`vendor_name\`, \`vendor_gst\`, \`po_id\`, \`po_number\`, \`project_id\`, \`project_title\`, \`bill_date\`, \`due_date\`, \`category\`, \`subtotal\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`gst_amount\`, \`tds_section\`, \`tds_rate\`, \`tds_amount\`, \`total_amount\`, \`paid_amount\`, \`returned_amount\`, \`refunded_amount\`, \`balance_amount\`, \`itc_eligible\`, \`status\`, \`expense_account_id\`, \`journal_entry_id\`, \`notes\`, \`items_json\`, \`created_by\`)
       VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, 'Material Purchase', ?, ?, ?, 0, ?, '', 0, 0, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      [
        billId, billNumber, po.vendor_id || '', po.vendor_name || 'Vendor',
        po.id, po.po_number, po.project_id || '', po.project_title || '',
        billDate, dueDate, subtotal, cgstAmount, sgstAmount, gstAmount,
        totalAmount, paidAmount, returnedAmount, refundedAmount, balanceAmount,
        status, settings.default_cogs_account_id || 'acc-5010', journalEntryId, po.notes || '',
        po.items_json || '[]', String(actor?.name || 'Admin')
      ]
    );

    const [createdRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1', [billId]);
    return createdRows[0];
  }

  private async adjustProductStockTx(
    conn: mysql.PoolConnection,
    params: {
      productId: string;
      deltaQty: number;
      warehouseId?: string;
      warehouseName?: string;
      movementType: 'SALES_RETURN' | 'PURCHASE_RETURN';
      referenceNumber: string;
      referenceId: string;
      notes: string;
      actorName: string;
      unit?: string;
      enteredQuantity?: number;
      enteredUnit?: string;
      conversionFactor?: number;
      packageId?: string;
      packageName?: string;
    }
  ): Promise<void> {
    if (!params.productId || !Number.isFinite(params.deltaQty) || params.deltaQty === 0) return;

    const [rows]: any = await conn.query('SELECT * FROM `solar_products` WHERE `id` = ? FOR UPDATE', [params.productId]);
    const prod = rows?.[0];
    if (!prod) return;

    const currentStock = Number(prod.current_stock || 0);
    if (params.deltaQty < 0 && currentStock + params.deltaQty < -0.0001) {
      throw new Error(`Insufficient stock for "${prod.name}": available ${currentStock}, requested deduction ${Math.abs(params.deltaQty)}.`);
    }

    const nextStock = roundQty4(Math.max(0, currentStock + params.deltaQty));
    let warehouseStocks: Record<string, number> = {};
    try {
      if (prod.warehouse_stocks_json) warehouseStocks = JSON.parse(prod.warehouse_stocks_json) || {};
    } catch {}

    const targetWhId = String(params.warehouseId || prod.warehouse_id || '').trim();
    const targetWhName = String(params.warehouseName || prod.warehouse_name || '').trim();
    if (targetWhId) {
      const prevWhQty = Number(warehouseStocks[targetWhId] ?? 0);
      warehouseStocks[targetWhId] = roundQty4(Math.max(0, prevWhQty + params.deltaQty));
    }

    await conn.query(
      'UPDATE `solar_products` SET `current_stock` = ?, `warehouse_stocks_json` = ? WHERE `id` = ?',
      [nextStock, JSON.stringify(warehouseStocks), prod.id]
    );

    const smId = `sm-${Date.now()}-${randHex(3)}`;
    const baseUnit = String(params.unit || prod.base_unit || prod.unit || 'NOS').trim();
    const enteredQty = params.enteredQuantity != null ? roundQty4(params.enteredQuantity) : roundQty4(Math.abs(params.deltaQty));
    const enteredUnit = String(params.enteredUnit || baseUnit).trim();
    const convFactor = Number(params.conversionFactor || 1) || 1;
    await conn.query(
      `INSERT INTO \`solar_stock_movements\` (
        \`id\`, \`product_id\`, \`product_name\`, \`sku\`, \`movement_type\`,
        \`quantity\`, \`unit\`, \`entered_quantity\`, \`entered_unit\`, \`conversion_factor\`,
        \`package_id\`, \`package_name\`,
        \`balance_after\`, \`reference_number\`, \`reference_id\`,
        \`warehouse_id\`, \`warehouse_name\`, \`target_warehouse_id\`, \`target_warehouse_name\`,
        \`notes\`, \`timestamp\`, \`performed_by\`
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, NOW(), ?)`,
      [
        smId,
        prod.id,
        prod.name,
        prod.sku || '',
        params.movementType,
        roundQty4(params.deltaQty),
        baseUnit,
        enteredQty,
        enteredUnit,
        convFactor,
        String(params.packageId || ''),
        String(params.packageName || ''),
        nextStock,
        params.referenceNumber,
        params.referenceId,
        targetWhId,
        targetWhName,
        params.notes,
        params.actorName
      ]
    );
  }

  // ==========================================================
  // DIRECT SALES INVOICE PAYMENT (WITH BANK SELECTION + GL)
  // ==========================================================
  public async recordSalesInvoicePayment(pool: mysql.Pool, invoiceId: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(Number(payload?.amount || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      const err: any = new Error('Payment amount must be greater than zero.');
      err.statusCode = 400;
      throw err;
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const payDate = toSqlDate(payload?.paymentDate || payload?.paidDate) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const [invRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE', [invoiceId]);
      const inv = invRows?.[0];
      if (!inv) {
        const err: any = new Error('Sales invoice not found.');
        err.statusCode = 404;
        throw err;
      }
      const invStatus = String(inv.payment_status || 'ISSUED').toUpperCase();
      if (invStatus === 'DRAFT' || invStatus === 'CANCELLED') {
        const err: any = new Error(`Cannot record payment against a ${invStatus} invoice.`);
        err.statusCode = 400;
        throw err;
      }

      const totalAmount = round2(Number(inv.total_amount || 0));
      const paidAmount = round2(Number(inv.paid_amount || 0));
      const returnedAmount = round2(Number(inv.returned_amount || 0));
      const refundedAmount = round2(Number(inv.refunded_amount || 0));
      const netPaid = round2(Math.max(0, paidAmount - refundedAmount));
      const remaining = round2(Math.max(0, totalAmount - returnedAmount - netPaid));

      if (amount > remaining + 0.01) {
        const err: any = new Error(`Payment amount (₹${amount.toFixed(2)}) exceeds remaining balance due (₹${remaining.toFixed(2)}).`);
        err.statusCode = 400;
        throw err;
      }

      const paymentMode = String(payload?.paymentMode || 'Bank NEFT/RTGS').trim();
      const { bank, coaId } = await this.resolveBankAccountTx(conn, payload?.bankAccountId, settings, paymentMode);

      await this.ensureSalesInvoiceJournalTx(conn, inv, settings, actor);

      const receiptId = `pay-${Date.now()}-${randHex(3)}`;
      const receiptNumber = String(payload?.receiptNumber || `RCPT-${payDate.slice(0, 4)}-${randDigits(4)}`).trim();
      const referenceNo = String(payload?.referenceNo || payload?.transactionReference || '').trim();
      const notes = String(payload?.notes || '').trim();

      const jeId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: payDate,
          referenceType: 'CUSTOMER_RECEIPT',
          referenceId: receiptId,
          referenceNumber: receiptNumber,
          narration: `Receipt ${receiptNumber} from ${inv.customer_name} against Invoice ${inv.invoice_number} (${bank.account_name})`,
          status: 'POSTED',
          lines: [
            {
              accountId: coaId,
              description: `${paymentMode} via ${bank.account_name}${referenceNo ? ` (${referenceNo})` : ''}`,
              projectId: inv.project_id || '',
              projectTitle: inv.project_title || '',
              partyType: 'CUSTOMER',
              partyId: inv.customer_id || '',
              partyName: inv.customer_name || '',
              bankAccountId: bank.id,
              debit: amount,
              credit: 0
            },
            {
              accountId: settings.default_ar_account_id || 'acc-1100',
              description: `Receivable settlement - ${inv.invoice_number}`,
              projectId: inv.project_id || '',
              projectTitle: inv.project_title || '',
              partyType: 'CUSTOMER',
              partyId: inv.customer_id || '',
              partyName: inv.customer_name || '',
              debit: 0,
              credit: amount
            }
          ]
        },
        actor
      );

      await conn.query(
        `INSERT INTO \`solar_payments\`
         (\`id\`, \`receipt_number\`, \`project_id\`, \`customer_id\`, \`customer_name\`, \`milestone\`, \`amount\`, \`status\`, \`due_date\`, \`paid_date\`, \`payment_mode\`, \`transaction_reference\`, \`notes\`, \`invoice_id\`, \`invoice_number\`, \`bank_account_id\`, \`journal_entry_id\`, \`tally_sync_status\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PAID', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NOT SYNCED')`,
        [
          receiptId,
          receiptNumber,
          inv.project_id || '',
          inv.customer_id || '',
          inv.customer_name || 'Solar Customer',
          `Against Invoice ${inv.invoice_number}`,
          amount,
          payDate,
          payDate,
          paymentMode,
          referenceNo,
          notes,
          inv.id,
          inv.invoice_number,
          bank.id,
          jeId
        ]
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
        [amount, bank.id]
      );

      const nextPaid = round2(paidAmount + amount);
      const nextNetPaid = round2(Math.max(0, nextPaid - refundedAmount));
      const nextBalance = round2(Math.max(0, totalAmount - returnedAmount - nextNetPaid));
      const nextStatus = nextBalance <= 0.01 ? 'PAID' : 'PARTIAL';

      await conn.query(
        'UPDATE `solar_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = ? WHERE `id` = ?',
        [nextPaid, nextBalance, nextStatus, bank.id, inv.id]
      );

      if (inv.project_id) {
        await conn.query('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?', [inv.project_id]).catch(() => {});
      }

      await this.logAudit(
        conn,
        actor,
        'CUSTOMER_PAYMENTS',
        'RECORD_INVOICE_PAYMENT',
        receiptId,
        receiptNumber,
        `Received ₹${amount.toFixed(2)} for Invoice ${inv.invoice_number} into ${bank.account_name}`
      );
      await conn.commit();
      return {
        invoiceId: inv.id,
        receiptId,
        receiptNumber,
        amount,
        bankAccountId: bank.id,
        bankAccountName: bank.account_name,
        paidAmount: nextPaid,
        balanceAmount: nextBalance,
        paymentStatus: nextStatus,
        journalEntryId: jeId
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // VENDOR SALES INVOICE PAYMENT (WITH BANK SELECTION + GL)
  // ==========================================================
  public async recordVendorSalesInvoicePayment(pool: mysql.Pool, invoiceId: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(Number(payload?.amount || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      const err: any = new Error('Payment amount must be greater than zero.');
      err.statusCode = 400;
      throw err;
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const payDate = toSqlDate(payload?.paymentDate) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const [invRows]: any = await conn.query('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE', [invoiceId]);
      const inv = invRows?.[0];
      if (!inv) {
        const err: any = new Error('Vendor sales invoice not found.');
        err.statusCode = 404;
        throw err;
      }

      const totalAmount = round2(Number(inv.total_amount || 0));
      const currentPaid = round2(Number(inv.paid_amount || 0));
      const returnedAmount = round2(Number(inv.returned_amount || 0));
      const refundedAmount = round2(Number(inv.refunded_amount || 0));
      const netPaid = round2(Math.max(0, currentPaid - refundedAmount));
      const remaining = round2(Math.max(0, totalAmount - returnedAmount - netPaid));

      if (amount > remaining + 0.01) {
        const err: any = new Error(`Payment amount (₹${amount.toFixed(2)}) exceeds remaining balance due (₹${remaining.toFixed(2)}).`);
        err.statusCode = 400;
        throw err;
      }

      const paymentMode = String(payload?.paymentMode || 'Bank NEFT/RTGS').trim();
      const { bank, coaId } = await this.resolveBankAccountTx(conn, payload?.bankAccountId, settings, paymentMode);

      await this.ensureVendorSalesInvoiceJournalTx(conn, inv, settings, actor);

      const paymentId = `vsip-${Date.now()}-${randHex(3)}`;
      const referenceNo = String(payload?.referenceNo || '').trim();
      const notes = String(payload?.notes || '').trim();
      const actorName = String(actor?.name || actor?.email || 'Admin');

      const jeId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: payDate,
          referenceType: 'VENDOR_SALES_RECEIPT',
          referenceId: paymentId,
          referenceNumber: inv.invoice_number,
          narration: `Vendor Sales Receipt from ${inv.vendor_name} for ${inv.invoice_number} (${bank.account_name})`,
          status: 'POSTED',
          lines: [
            {
              accountId: coaId,
              description: `${paymentMode} via ${bank.account_name}${referenceNo ? ` (${referenceNo})` : ''}`,
              partyType: 'VENDOR',
              partyId: inv.vendor_id || '',
              partyName: inv.vendor_name || '',
              bankAccountId: bank.id,
              debit: amount,
              credit: 0
            },
            {
              accountId: settings.default_ar_account_id || 'acc-1100',
              description: `Vendor Sales Receivable settlement - ${inv.invoice_number}`,
              partyType: 'VENDOR',
              partyId: inv.vendor_id || '',
              partyName: inv.vendor_name || '',
              debit: 0,
              credit: amount
            }
          ]
        },
        actor
      );

      await conn.query(
        `INSERT INTO \`solar_vendor_sales_payments\`
         (\`id\`, \`invoice_id\`, \`vendor_id\`, \`payment_date\`, \`amount\`, \`payment_mode\`, \`reference_no\`, \`notes\`, \`bank_account_id\`, \`journal_entry_id\`, \`recorded_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, invoiceId, inv.vendor_id, payDate, amount, paymentMode, referenceNo, notes, bank.id, jeId, actorName]
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
        [amount, bank.id]
      );

      const nextPaid = round2(currentPaid + amount);
      const nextNetPaid = round2(Math.max(0, nextPaid - refundedAmount));
      const nextBalance = round2(Math.max(0, totalAmount - returnedAmount - nextNetPaid));
      const dueDate = toSqlDate(inv.due_date) || '';
      const today = todaySql();
      const nextStatus =
        nextBalance <= 0.01 && totalAmount > 0
          ? 'PAID'
          : nextNetPaid > 0.01
          ? 'PARTIALLY_PAID'
          : dueDate && dueDate < today
          ? 'OVERDUE'
          : 'ISSUED';

      await conn.query(
        'UPDATE `solar_vendor_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ?, `bank_account_id` = ?, `updated_by` = ? WHERE `id` = ?',
        [nextPaid, nextBalance, nextStatus, bank.id, actorName, invoiceId]
      );

      await this.logAudit(
        conn,
        actor,
        'VENDOR_SALES',
        'RECORD_VSI_PAYMENT',
        paymentId,
        inv.invoice_number,
        `Received ₹${amount.toFixed(2)} for Vendor Sales Invoice ${inv.invoice_number} into ${bank.account_name}`
      );
      await conn.commit();
      return { paymentId, bankAccountId: bank.id, bankAccountName: bank.account_name, journalEntryId: jeId, nextPaid, nextBalance, nextStatus };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // DIRECT PURCHASE ORDER PAYMENT (WITH BANK SELECTION + TDS + GL)
  // ==========================================================
  public async recordPurchaseOrderPayment(pool: mysql.Pool, poId: string, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(Number(payload?.amount || 0));
    const tdsDeducted = round2(Number(payload?.tdsDeducted || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      const err: any = new Error('Payment amount must be greater than zero.');
      err.statusCode = 400;
      throw err;
    }
    if (tdsDeducted < 0 || tdsDeducted >= amount) {
      const err: any = new Error('TDS deducted must be >= 0 and less than gross payment amount.');
      err.statusCode = 400;
      throw err;
    }
    const netPaid = round2(amount - tdsDeducted);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const payDate = toSqlDate(payload?.paymentDate) || todaySql();
      await this.assertNotLockedDate(conn, payDate);

      const [poRows]: any = await conn.query('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE', [poId]);
      const po = poRows?.[0];
      if (!po) {
        const err: any = new Error('Purchase order not found.');
        err.statusCode = 404;
        throw err;
      }
      if (String(po.status || '').toUpperCase() === 'CANCELLED') {
        const err: any = new Error('Cannot record payment for a cancelled purchase order.');
        err.statusCode = 400;
        throw err;
      }

      const totalAmount = round2(Number(po.total_amount || 0));
      const paidAmount = round2(Number(po.paid_amount || 0));
      const returnedAmount = round2(Number(po.returned_amount || 0));
      const refundedAmount = round2(Number(po.refunded_amount || 0));
      const netAlreadyPaid = round2(Math.max(0, paidAmount - refundedAmount));
      const remaining = round2(Math.max(0, totalAmount - returnedAmount - netAlreadyPaid));

      if (amount > remaining + 0.01) {
        const err: any = new Error(`Payment amount (₹${amount.toFixed(2)}) exceeds remaining PO payable balance (₹${remaining.toFixed(2)}).`);
        err.statusCode = 400;
        throw err;
      }

      const paymentMode = String(payload?.paymentMode || 'Bank NEFT/RTGS').trim();
      const { bank, coaId } = await this.resolveBankAccountTx(conn, payload?.bankAccountId, settings, paymentMode);

      const bill = await this.ensurePurchaseOrderBillTx(conn, po, settings, actor);

      const payId = `vpay-${Date.now()}-${randHex(3)}`;
      const paymentNumber = String(payload?.paymentNumber || `VPAY-${payDate.slice(0, 4)}-${randDigits(4)}`).trim();
      const referenceNo = String(payload?.referenceNo || '').trim();
      const notes = String(payload?.notes || '').trim();

      const jLines: any[] = [
        {
          accountId: settings.default_ap_account_id || 'acc-2010',
          description: `PO ${po.po_number} payment to ${po.vendor_name}`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: amount,
          credit: 0
        },
        {
          accountId: coaId,
          description: `Paid via ${bank.account_name} (${paymentMode})${referenceNo ? ` Ref: ${referenceNo}` : ''}`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          bankAccountId: bank.id,
          debit: 0,
          credit: netPaid
        }
      ];
      if (tdsDeducted > 0) {
        jLines.push({
          accountId: settings.default_tds_account_id || 'acc-2150',
          description: `TDS ${payload?.tdsSection || '194C'} deducted from ${po.vendor_name}`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: 0,
          credit: tdsDeducted
        });
      }

      const jeId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: payDate,
          referenceType: 'VENDOR_PAYMENT',
          referenceId: payId,
          referenceNumber: paymentNumber,
          narration: `Vendor payment ${paymentNumber} to ${po.vendor_name} for PO ${po.po_number} (${bank.account_name})`,
          status: 'POSTED',
          lines: jLines
        },
        actor
      );

      await conn.query(
        `INSERT INTO \`solar_acc_vendor_payments\`
         (\`id\`, \`payment_number\`, \`bill_id\`, \`vendor_id\`, \`vendor_name\`, \`payment_date\`, \`amount\`, \`tds_deducted\`, \`net_paid\`, \`bank_account_id\`, \`payment_mode\`, \`reference_no\`, \`notes\`, \`journal_entry_id\`, \`recorded_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payId, paymentNumber, bill.id, po.vendor_id || '', po.vendor_name || 'Vendor', payDate,
          amount, tdsDeducted, netPaid, bank.id, paymentMode, referenceNo, notes, jeId, String(actor?.name || 'Admin')
        ]
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
        [netPaid, bank.id]
      );

      const nextPaid = round2(paidAmount + amount);
      const nextNetPaid = round2(Math.max(0, nextPaid - refundedAmount));
      const nextBalance = round2(Math.max(0, totalAmount - returnedAmount - nextNetPaid));
      const nextBillStatus = nextBalance <= 0.01 ? 'PAID' : 'PARTIAL';
      const nextPoPayStatus = nextBalance <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

      await conn.query(
        'UPDATE `solar_acc_vendor_bills` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
        [nextPaid, nextBalance, nextBillStatus, bill.id]
      );
      await conn.query(
        'UPDATE `solar_purchase_orders` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = ? WHERE `id` = ?',
        [nextPaid, nextBalance, nextPoPayStatus, bank.id, po.id]
      );

      if (tdsDeducted > 0) {
        const [vRows]: any = await conn.query('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1', [po.vendor_id || '']);
        const pan = vRows?.[0]?.pan_number || '';
        const tdsRate = round2((tdsDeducted / Math.max(1, amount)) * 100);
        await conn.query(
          `INSERT INTO \`solar_acc_tds_entries\`
           (\`id\`, \`section\`, \`party_type\`, \`party_id\`, \`party_name\`, \`pan_number\`, \`source_type\`, \`source_id\`, \`source_number\`, \`deduction_date\`, \`gross_amount\`, \`tds_rate\`, \`tds_amount\`, \`status\`)
           VALUES (?, ?, 'VENDOR', ?, ?, ?, 'VENDOR_PAYMENT', ?, ?, ?, ?, ?, ?, 'DEDUCTED')`,
          [
            `tds-${Date.now()}-${randHex(3)}`,
            payload?.tdsSection || '194C',
            po.vendor_id || '',
            po.vendor_name || 'Vendor',
            pan,
            payId,
            paymentNumber,
            payDate,
            amount,
            tdsRate,
            tdsDeducted
          ]
        );
      }

      await this.logAudit(
        conn,
        actor,
        'VENDOR_PAYMENTS',
        'RECORD_PO_PAYMENT',
        payId,
        paymentNumber,
        `Paid ₹${netPaid.toFixed(2)} for PO ${po.po_number} via ${bank.account_name}`
      );
      await conn.commit();
      return {
        purchaseOrderId: po.id,
        purchaseNumber: po.po_number,
        poNumber: po.po_number,
        billId: bill.id,
        paymentId: payId,
        paymentNumber,
        amount,
        tdsDeducted,
        netPaid,
        bankAccountId: bank.id,
        bankAccountName: bank.account_name,
        paidAmount: nextPaid,
        balanceAmount: nextBalance,
        paymentStatus: nextPoPayStatus,
        journalEntryId: jeId
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // SALES RETURNS (CREDIT NOTES + INVENTORY RESTOCK + BANK REFUND + GL)
  // ==========================================================
  public async getSalesReturns(pool: mysql.Pool): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_sales_returns` ORDER BY `return_date` DESC, `created_at` DESC');
    if (!rows || rows.length === 0) return [];
    const [itemRows]: any = await pool.query('SELECT * FROM `solar_sales_return_items` ORDER BY `line_order` ASC, `id` ASC');
    const itemsByReturn = new Map<string, any[]>();
    for (const it of itemRows || []) {
      let pkgComps: any[] | undefined = undefined;
      try {
        if (it.package_components_json) {
          const p = JSON.parse(it.package_components_json);
          if (Array.isArray(p)) pkgComps = p;
        }
      } catch {}
      const list = itemsByReturn.get(it.return_id) || [];
      list.push({
        id: it.id,
        productId: it.product_id || undefined,
        packageId: it.package_id || undefined,
        isPackage: Boolean(it.is_package),
        description: it.description,
        hsnCode: it.hsn_code || '',
        unit: it.unit || 'Nos',
        baseQuantity: it.base_quantity != null ? roundQty4(Number(it.base_quantity) || 0) : roundQty4(Number(it.quantity) || 0),
        baseUnit: it.base_unit || it.unit || 'Nos',
        conversionFactor: it.conversion_factor != null ? Number(it.conversion_factor) || 1 : 1,
        packageComponents: pkgComps,
        originalQuantity: roundQty4(Number(it.original_quantity) || 0),
        quantity: roundQty4(Number(it.quantity) || 0),
        rate: Number(it.rate) || 0,
        taxableAmount: Number(it.taxable_amount) || 0,
        gstRate: Number(it.gst_rate) || 0,
        cgstAmount: Number(it.cgst_amount) || 0,
        sgstAmount: Number(it.sgst_amount) || 0,
        igstAmount: Number(it.igst_amount) || 0,
        taxAmount: Number(it.tax_amount) || 0,
        totalAmount: Number(it.total_amount) || 0
      });
      itemsByReturn.set(it.return_id, list);
    }
    return (rows || []).map((r: any) => {
      const modeRaw = String(r.return_mode || 'PRODUCT_ONLY').toUpperCase();
      const returnMode =
        modeRaw === 'FINANCIAL_ONLY' || modeRaw === 'COMBINED' ? modeRaw : 'PRODUCT_ONLY';
      return {
        id: r.id,
        returnNumber: r.return_number,
        returnDate: toSqlDate(r.return_date) || '',
        targetType: r.target_type === 'VENDOR_INVOICE' ? 'VENDOR_INVOICE' : 'CUSTOMER_INVOICE',
        returnMode,
        reasonCategory: r.reason_category || '',
        invoiceId: r.invoice_id,
        invoiceNumber: r.invoice_number || '',
        partyId: r.party_id || '',
        partyName: r.party_name,
        projectId: r.project_id || '',
        projectTitle: r.project_title || '',
        reason: r.reason || '',
        notes: r.notes || '',
        warehouseId: r.warehouse_id || '',
        warehouseName: r.warehouse_name || '',
        restockInventory: Boolean(r.restock_inventory),
        items: itemsByReturn.get(r.id) || [],
        productSubtotal: Number(r.product_subtotal ?? r.subtotal ?? 0) || 0,
        productTaxAmount: Number(r.product_tax_amount ?? r.tax_amount ?? 0) || 0,
        productTotalAmount: Number(r.product_total_amount ?? r.total_amount ?? 0) || 0,
        adjustmentSubtotal: Number(r.adjustment_subtotal ?? 0) || 0,
        adjustmentCgstAmount: Number(r.adjustment_cgst_amount ?? 0) || 0,
        adjustmentSgstAmount: Number(r.adjustment_sgst_amount ?? 0) || 0,
        adjustmentIgstAmount: Number(r.adjustment_igst_amount ?? 0) || 0,
        adjustmentTaxAmount: Number(r.adjustment_tax_amount ?? 0) || 0,
        adjustmentTotalAmount: Number(r.adjustment_total_amount ?? 0) || 0,
        subtotal: Number(r.subtotal) || 0,
        cgstAmount: Number(r.cgst_amount) || 0,
        sgstAmount: Number(r.sgst_amount) || 0,
        igstAmount: Number(r.igst_amount) || 0,
        taxAmount: Number(r.tax_amount) || 0,
        totalAmount: Number(r.total_amount) || 0,
        settlementMode: r.settlement_mode === 'BANK_REFUND' ? 'BANK_REFUND' : 'CREDIT_NOTE',
        refundAmount: Number(r.refund_amount) || 0,
        bankAccountId: r.bank_account_id || '',
        bankAccountName: r.bank_account_name || '',
        creditJournalEntryId: r.credit_journal_entry_id || '',
        refundJournalEntryId: r.refund_journal_entry_id || '',
        status: r.status || 'POSTED',
        createdBy: r.created_by || '',
        createdAt: r.created_at,
        updatedAt: r.updated_at
      };
    });
  }

  public async createSalesReturn(pool: mysql.Pool, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const targetType = payload?.targetType === 'VENDOR_INVOICE' ? 'VENDOR_INVOICE' : 'CUSTOMER_INVOICE';
    const rawMode = String(payload?.returnMode || 'PRODUCT_ONLY').toUpperCase().trim();
    const returnMode = (rawMode === 'FINANCIAL_ONLY' || rawMode === 'COMBINED') ? rawMode : 'PRODUCT_ONLY';

    if (returnMode !== 'PRODUCT_ONLY') {
      const actorRole = String(actor?.role || '').toUpperCase().trim();
      if (!['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'ACCOUNTS MANAGER'].includes(actorRole)) {
        const err: any = new Error('Only Admin or Accountant roles can issue Financial / GST Adjustment credit notes.');
        err.statusCode = 403;
        throw err;
      }
    }

    const invoiceId = String(payload?.invoiceId || '').trim();
    if (!invoiceId) {
      const err: any = new Error('Source invoice is required for a sales return.');
      err.statusCode = 400;
      throw err;
    }
    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const submittedItems = rawItems.filter((it: any) => Number(it?.quantity || 0) > 0);
    if (returnMode === 'PRODUCT_ONLY' && submittedItems.length === 0) {
      const err: any = new Error('Specify return quantity greater than 0 for at least one line item.');
      err.statusCode = 400;
      throw err;
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const returnDate = toSqlDate(payload?.returnDate) || todaySql();
      await this.assertNotLockedDate(conn, returnDate);

      let inv: any = null;
      let origItems: any[] = [];
      let isInterState = false;
      let partyId = '';
      let partyName = '';
      let projectId = '';
      let projectTitle = '';
      let defaultWarehouseId = '';

      if (targetType === 'CUSTOMER_INVOICE') {
        const [invRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE', [invoiceId]);
        inv = invRows?.[0];
        if (!inv) {
          const err: any = new Error('Customer sales invoice not found.');
          err.statusCode = 404;
          throw err;
        }
        const st = String(inv.payment_status || 'ISSUED').toUpperCase();
        if (st === 'DRAFT' || st === 'CANCELLED') {
          const err: any = new Error(`Cannot process sales return against a ${st} invoice.`);
          err.statusCode = 400;
          throw err;
        }
        try {
          origItems = inv.items_json ? JSON.parse(inv.items_json) : [];
        } catch {
          origItems = [];
        }
        isInterState = String(inv.supply_type || '').toUpperCase() === 'INTER_STATE' || Number(inv.igst_amount || 0) > 0;
        partyId = inv.customer_id || '';
        partyName = inv.customer_name || 'Solar Customer';
        projectId = inv.project_id || '';
        projectTitle = inv.project_title || '';
        defaultWarehouseId = inv.warehouse_id || '';
      } else {
        const [invRows]: any = await conn.query('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE', [invoiceId]);
        inv = invRows?.[0];
        if (!inv) {
          const err: any = new Error('Vendor sales invoice not found.');
          err.statusCode = 404;
          throw err;
        }
        const st = String(inv.status || 'ISSUED').toUpperCase();
        if (st === 'DRAFT' || st === 'CANCELLED') {
          const err: any = new Error(`Cannot process sales return against a ${st} vendor sales invoice.`);
          err.statusCode = 400;
          throw err;
        }
        const [vsiItems]: any = await conn.query(
          'SELECT * FROM `solar_vendor_sales_invoice_items` WHERE `invoice_id` = ? ORDER BY `line_order` ASC',
          [invoiceId]
        );
        origItems = (vsiItems || []).map((r: any) => {
          let pkgComps: any[] | undefined = undefined;
          try {
            if (r.package_components_json) {
              const p = JSON.parse(r.package_components_json);
              if (Array.isArray(p)) pkgComps = p;
            }
          } catch {}
          return {
            productId: r.product_id || undefined,
            packageId: r.package_id || undefined,
            isPackage: Boolean(r.is_package),
            baseQuantity: r.base_quantity != null ? Number(r.base_quantity) : Number(r.quantity) || 0,
            baseUnit: r.base_unit || r.unit || 'NOS',
            conversionFactor: r.conversion_factor != null ? Number(r.conversion_factor) || 1 : 1,
            packageComponents: pkgComps,
            description: r.description,
            hsnCode: r.hsn_code || '',
            unit: r.unit || 'NOS',
            quantity: Number(r.quantity) || 0,
            rate: Number(r.rate) || 0,
            taxableAmount: Number(r.taxable_amount) || 0,
            gstRate: Number(r.gst_rate) || 0
          };
        });
        isInterState = inv.supply_type === 'INTER_STATE' || Number(inv.igst_amount || 0) > 0;
        partyId = inv.vendor_id || '';
        partyName = inv.vendor_name || 'Vendor';
        defaultWarehouseId = inv.warehouse_id || '';
      }

      // Compute previously returned quantities per item key
      const [prevItemRows]: any = await conn.query(
        `SELECT sri.\`product_id\`, sri.\`package_id\`, sri.\`description\`, SUM(sri.\`quantity\`) AS prev_qty
         FROM \`solar_sales_return_items\` sri
         INNER JOIN \`solar_sales_returns\` sr ON sr.\`id\` = sri.\`return_id\`
         WHERE sr.\`target_type\` = ? AND sr.\`invoice_id\` = ? AND sr.\`status\` = 'POSTED'
         GROUP BY sri.\`product_id\`, sri.\`package_id\`, sri.\`description\``,
        [targetType, invoiceId]
      );
      const prevByKey = new Map<string, number>();
      for (const r of prevItemRows || []) {
        const key = r.package_id
          ? `pkg:${r.package_id}`
          : r.product_id
          ? `pid:${r.product_id}`
          : `desc:${String(r.description || '').trim().toLowerCase()}`;
        prevByKey.set(key, roundQty4((prevByKey.get(key) || 0) + (Number(r.prev_qty) || 0)));
      }

      let productSubtotal = 0;
      let productCgst = 0;
      let productSgst = 0;
      let productIgst = 0;
      const computedLines: any[] = [];

      if (returnMode !== 'FINANCIAL_ONLY') {
        for (const subItem of submittedItems) {
          const reqPid = String(subItem?.productId || '').trim();
          const reqPkgId = String(subItem?.packageId || '').trim();
          const reqDesc = String(subItem?.description || '').trim();
          const qty = roundQty4(Number(subItem.quantity) || 0);
          if (!Number.isFinite(qty) || qty <= 0) continue;

          const match = origItems.find((oi: any) =>
            (reqPkgId && String(oi.packageId || '') === reqPkgId) ||
            (reqPid && String(oi.productId || '') === reqPid) ||
            (reqDesc && String(oi.description || oi.productName || oi.name || '').trim().toLowerCase() === reqDesc.toLowerCase())
          );
          if (!match) {
            const err: any = new Error(`Return item "${reqDesc || reqPkgId || reqPid}" does not match any line item on invoice ${inv.invoice_number}.`);
            err.statusCode = 400;
            throw err;
          }

          const origQty = roundQty4(Number(match.quantity || 0));
          const effPkgId = String(match.packageId || reqPkgId || '').trim();
          const effPid = String(match.productId || reqPid || '').trim();
          const itemKey = effPkgId
            ? `pkg:${effPkgId}`
            : effPid
            ? `pid:${effPid}`
            : `desc:${String(match.description || match.productName || match.name || reqDesc).trim().toLowerCase()}`;
          const prevQty = prevByKey.get(itemKey) || 0;
          const maxRemainingQty = roundQty4(Math.max(0, origQty - prevQty));
          if (qty > maxRemainingQty + 0.0001) {
            const err: any = new Error(
              `Return quantity (${qty}) for "${match.description || match.productName || reqDesc}" exceeds remaining returnable quantity (${maxRemainingQty}).`
            );
            err.statusCode = 400;
            throw err;
          }
          prevByKey.set(itemKey, roundQty4(prevQty + qty));

          const origRate = Number(match.rate ?? match.unitPrice ?? 0);
          const origTaxable = Number(match.taxableAmount ?? match.total ?? (origQty * origRate));
          const effectiveUnitRate = origQty > 0 ? (origTaxable / origQty) : origRate;
          const lineTaxable = round2(qty * effectiveUnitRate);
          const gstRate = Number(match.gstRate ?? match.taxRatePercent ?? (Number(inv.subtotal || 0) > 0 ? round2((Number(inv.tax_amount ?? inv.gst_amount ?? 0) / Number(inv.subtotal)) * 100) : 0));
          const lineTax = round2((lineTaxable * gstRate) / 100);
          const lineIgst = isInterState ? lineTax : 0;
          const lineCgst = isInterState ? 0 : round2(lineTax / 2);
          const lineSgst = isInterState ? 0 : round2(lineTax - lineCgst);
          const lineTotal = round2(lineTaxable + lineTax);

          productSubtotal = round2(productSubtotal + lineTaxable);
          productCgst = round2(productCgst + lineCgst);
          productSgst = round2(productSgst + lineSgst);
          productIgst = round2(productIgst + lineIgst);

          const isPkg = Boolean(match.isPackage || effPkgId);
          const convFactor = isPkg ? 1 : (Number(match.conversionFactor || subItem.conversionFactor || 1) || 1);
          const baseQuantity = isPkg ? qty : roundQty4(qty * convFactor);
          const baseUnit = String(match.baseUnit || subItem.baseUnit || match.unit || 'Nos');

          computedLines.push({
            productId: effPid || null,
            packageId: effPkgId || null,
            isPackage: isPkg,
            baseQuantity,
            baseUnit,
            conversionFactor: convFactor,
            packageComponents: Array.isArray(match.packageComponents)
              ? match.packageComponents
              : (Array.isArray(subItem.packageComponents) ? subItem.packageComponents : null),
            description: String(match.description || match.productName || match.name || reqDesc),
            hsnCode: String(match.hsnCode || ''),
            unit: String(match.unit || 'Nos'),
            originalQuantity: origQty,
            quantity: qty,
            rate: round2(effectiveUnitRate),
            taxableAmount: lineTaxable,
            gstRate,
            cgstAmount: lineCgst,
            sgstAmount: lineSgst,
            igstAmount: lineIgst,
            taxAmount: lineTax,
            totalAmount: lineTotal
          });
        }
      }

      // Compute financial / GST adjustment amounts when mode is FINANCIAL_ONLY or COMBINED
      const isFinancialMode = returnMode === 'FINANCIAL_ONLY' || returnMode === 'COMBINED';
      const adjustmentSubtotal = isFinancialMode ? round2(Math.max(0, Number(payload?.adjustmentSubtotal ?? 0) || 0)) : 0;
      let adjustmentCgst = 0;
      let adjustmentSgst = 0;
      let adjustmentIgst = 0;

      if (isFinancialMode) {
        const hasSplit =
          payload?.adjustmentCgstAmount !== undefined ||
          payload?.adjustmentSgstAmount !== undefined ||
          payload?.adjustmentIgstAmount !== undefined;
        if (hasSplit) {
          adjustmentCgst = round2(Math.max(0, Number(payload?.adjustmentCgstAmount ?? 0) || 0));
          adjustmentSgst = round2(Math.max(0, Number(payload?.adjustmentSgstAmount ?? 0) || 0));
          adjustmentIgst = round2(Math.max(0, Number(payload?.adjustmentIgstAmount ?? 0) || 0));
          if (isInterState && (adjustmentCgst > 0.01 || adjustmentSgst > 0.01)) {
            const err: any = new Error('Inter-state invoice financial adjustments must use IGST only (CGST/SGST must be 0).');
            err.statusCode = 400;
            throw err;
          }
          if (!isInterState && adjustmentIgst > 0.01) {
            const err: any = new Error('Intra-state invoice financial adjustments must use CGST + SGST only (IGST must be 0).');
            err.statusCode = 400;
            throw err;
          }
        } else if (Number(payload?.adjustmentTaxAmount ?? 0) > 0) {
          const t = round2(Number(payload.adjustmentTaxAmount));
          if (isInterState) {
            adjustmentIgst = t;
          } else {
            adjustmentCgst = round2(t / 2);
            adjustmentSgst = round2(t - adjustmentCgst);
          }
        } else if (Number(payload?.adjustmentGstRate ?? 0) > 0 && adjustmentSubtotal > 0) {
          const t = round2((adjustmentSubtotal * Number(payload.adjustmentGstRate)) / 100);
          if (isInterState) {
            adjustmentIgst = t;
          } else {
            adjustmentCgst = round2(t / 2);
            adjustmentSgst = round2(t - adjustmentCgst);
          }
        }
      }

      const adjustmentTaxAmount = round2(adjustmentCgst + adjustmentSgst + adjustmentIgst);
      const adjustmentTotalAmount = round2(adjustmentSubtotal + adjustmentTaxAmount);

      if (returnMode === 'PRODUCT_ONLY' && computedLines.length === 0) {
        const err: any = new Error('No valid returnable line items found.');
        err.statusCode = 400;
        throw err;
      }
      if (returnMode === 'FINANCIAL_ONLY' && adjustmentTotalAmount <= 0) {
        const err: any = new Error('Financial / GST adjustment total must be greater than zero.');
        err.statusCode = 400;
        throw err;
      }
      if (returnMode === 'COMBINED' && computedLines.length === 0 && adjustmentTotalAmount <= 0) {
        const err: any = new Error('Specify returned products or a financial/GST adjustment greater than zero.');
        err.statusCode = 400;
        throw err;
      }

      const productTaxAmount = round2(productCgst + productSgst + productIgst);
      const productTotalAmount = round2(productSubtotal + productTaxAmount);

      const subtotal = round2(productSubtotal + adjustmentSubtotal);
      const cgstTotal = round2(productCgst + adjustmentCgst);
      const sgstTotal = round2(productSgst + adjustmentSgst);
      const igstTotal = round2(productIgst + adjustmentIgst);
      const taxAmount = round2(cgstTotal + sgstTotal + igstTotal);
      const totalAmount = round2(subtotal + taxAmount);

      const invTotal = round2(Number(inv.total_amount || 0));
      const invPaid = round2(Number(inv.paid_amount || 0));
      const invReturned = round2(Number(inv.returned_amount || 0));
      const invRefunded = round2(Number(inv.refunded_amount || 0));
      const remainingReturnValue = round2(Math.max(0, invTotal - invReturned));
      if (totalAmount > remainingReturnValue + 0.05) {
        const err: any = new Error(`Return / Adjustment total (₹${totalAmount.toFixed(2)}) exceeds remaining non-returned invoice value (₹${remainingReturnValue.toFixed(2)}).`);
        err.statusCode = 400;
        throw err;
      }

      const settlementMode = payload?.settlementMode === 'BANK_REFUND' ? 'BANK_REFUND' : 'CREDIT_NOTE';
      const refundAmount = settlementMode === 'BANK_REFUND' ? round2(Number(payload?.refundAmount ?? totalAmount)) : 0;
      const netPaidSoFar = round2(Math.max(0, invPaid - invRefunded));

      let bank: any = null;
      let bankCoaId = '';
      if (settlementMode === 'BANK_REFUND') {
        if (netPaidSoFar <= 0) {
          const err: any = new Error('Cannot issue a Cash/Bank refund because no net payment has been received on this invoice. Use Credit Note adjustment instead.');
          err.statusCode = 400;
          throw err;
        }
        if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
          const err: any = new Error('Refund amount must be greater than zero for Bank Refund settlement.');
          err.statusCode = 400;
          throw err;
        }
        if (refundAmount > totalAmount + 0.01) {
          const err: any = new Error(`Refund amount (₹${refundAmount.toFixed(2)}) cannot exceed Credit Note total (₹${totalAmount.toFixed(2)}).`);
          err.statusCode = 400;
          throw err;
        }
        if (refundAmount > netPaidSoFar + 0.01) {
          const err: any = new Error(`Refund amount (₹${refundAmount.toFixed(2)}) exceeds net paid amount available for refund (₹${netPaidSoFar.toFixed(2)}).`);
          err.statusCode = 400;
          throw err;
        }
        const resolved = await this.resolveBankAccountTx(conn, payload?.bankAccountId, settings);
        bank = resolved.bank;
        bankCoaId = resolved.coaId;
      }

      // Ensure source invoice JE exists first
      if (targetType === 'CUSTOMER_INVOICE') {
        await this.ensureSalesInvoiceJournalTx(conn, inv, settings, actor);
      } else {
        await this.ensureVendorSalesInvoiceJournalTx(conn, inv, settings, actor);
      }

      const id = `sr-${Date.now()}-${randHex(3)}`;
      const returnNumber = String(payload?.returnNumber || `CN-${returnDate.slice(0, 4)}-${randDigits(4)}`).trim();
      const restockInventory = returnMode === 'FINANCIAL_ONLY' ? false : (payload?.restockInventory !== false);
      const warehouseId = String(payload?.warehouseId || defaultWarehouseId || '').trim();
      const warehouseName = String(payload?.warehouseName || '').trim();
      const reasonCategory = String(payload?.reasonCategory || '').trim();
      const actorName = String(actor?.name || actor?.email || 'Admin');

      // 1. Post Credit Note Journal Entry: Dr Revenue (+ Dr Output GST) / Cr AR
      const revAccId = targetType === 'VENDOR_INVOICE' ? 'acc-4030' : (settings.default_sales_account_id || 'acc-4010');
      const cnLines: any[] = [];
      if (subtotal > 0) {
        cnLines.push({
          accountId: revAccId,
          description: `${returnMode === 'FINANCIAL_ONLY' ? 'Credit Note Adjustment' : 'Sales Return'} ${returnNumber} against ${inv.invoice_number}`,
          projectId,
          projectTitle,
          partyType: targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER',
          partyId,
          partyName,
          debit: subtotal,
          credit: 0
        });
      }
      if (taxAmount > 0) {
        cnLines.push({
          accountId: settings.default_output_gst_account_id || 'acc-2100',
          description: `Output GST Reversal - ${returnNumber}`,
          projectId,
          projectTitle,
          partyType: targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER',
          partyId,
          partyName,
          debit: taxAmount,
          credit: 0
        });
      }
      cnLines.push({
        accountId: settings.default_ar_account_id || 'acc-1100',
        description: `Credit Note ${returnNumber} - ${partyName}`,
        projectId,
        projectTitle,
        partyType: targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER',
        partyId,
        partyName,
        debit: 0,
        credit: totalAmount
      });

      const creditJournalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: returnDate,
          referenceType: 'SALES_RETURN',
          referenceId: id,
          referenceNumber: returnNumber,
          narration: `${returnMode === 'FINANCIAL_ONLY' ? 'GST/Price Credit Note' : 'Sales Return'} ${returnNumber} against ${inv.invoice_number} (${partyName})`,
          status: 'POSTED',
          lines: cnLines
        },
        actor
      );

      // 2. Optional Bank Refund Journal Entry + Bank Balance update
      let refundJournalEntryId = '';
      if (settlementMode === 'BANK_REFUND' && bank && refundAmount > 0) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
          [refundAmount, bank.id]
        );
        refundJournalEntryId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: returnDate,
            referenceType: 'SALES_RETURN_REFUND',
            referenceId: id,
            referenceNumber: returnNumber,
            narration: `Sales Return Refund ${returnNumber} to ${partyName} via ${bank.account_name}`,
            status: 'POSTED',
            lines: [
              {
                accountId: settings.default_ar_account_id || 'acc-1100',
                description: `Customer Refund ${returnNumber} - ${partyName}`,
                projectId,
                projectTitle,
                partyType: targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER',
                partyId,
                partyName,
                debit: refundAmount,
                credit: 0
              },
              {
                accountId: bankCoaId,
                description: `Refund paid via ${bank.account_name}`,
                projectId,
                projectTitle,
                partyType: targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER',
                partyId,
                partyName,
                bankAccountId: bank.id,
                debit: 0,
                credit: refundAmount
              }
            ]
          },
          actor
        );
      }

      // 3. Persist Sales Return header & lines
      await conn.query(
        `INSERT INTO \`solar_sales_returns\`
         (\`id\`, \`return_number\`, \`return_date\`, \`target_type\`, \`return_mode\`, \`reason_category\`, \`invoice_id\`, \`invoice_number\`, \`party_id\`, \`party_name\`, \`project_id\`, \`project_title\`, \`reason\`, \`notes\`, \`warehouse_id\`, \`warehouse_name\`, \`restock_inventory\`,
          \`product_subtotal\`, \`product_tax_amount\`, \`product_total_amount\`,
          \`adjustment_subtotal\`, \`adjustment_cgst_amount\`, \`adjustment_sgst_amount\`, \`adjustment_igst_amount\`, \`adjustment_tax_amount\`, \`adjustment_total_amount\`,
          \`subtotal\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`tax_amount\`, \`total_amount\`, \`settlement_mode\`, \`refund_amount\`, \`bank_account_id\`, \`bank_account_name\`, \`credit_journal_entry_id\`, \`refund_journal_entry_id\`, \`status\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`,
        [
          id, returnNumber, returnDate, targetType, returnMode, reasonCategory, inv.id, inv.invoice_number, partyId, partyName,
          projectId, projectTitle, String(payload?.reason || '').trim(), String(payload?.notes || '').trim(),
          warehouseId, warehouseName, restockInventory ? 1 : 0,
          productSubtotal, productTaxAmount, productTotalAmount,
          adjustmentSubtotal, adjustmentCgst, adjustmentSgst, adjustmentIgst, adjustmentTaxAmount, adjustmentTotalAmount,
          subtotal, cgstTotal, sgstTotal, igstTotal, taxAmount, totalAmount,
          settlementMode, refundAmount, bank?.id || '', bank?.account_name || '', creditJournalEntryId, refundJournalEntryId, actorName
        ]
      );

      for (let i = 0; i < computedLines.length; i++) {
        const li = computedLines[i];
        const pkgCompsJson = Array.isArray(li.packageComponents) && li.packageComponents.length > 0
          ? JSON.stringify(li.packageComponents)
          : null;
        await conn.query(
          `INSERT INTO \`solar_sales_return_items\`
           (\`id\`, \`return_id\`, \`line_order\`, \`product_id\`, \`package_id\`, \`is_package\`, \`description\`, \`hsn_code\`, \`unit\`, \`base_quantity\`, \`base_unit\`, \`conversion_factor\`, \`package_components_json\`, \`original_quantity\`, \`quantity\`, \`rate\`, \`taxable_amount\`, \`gst_rate\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`tax_amount\`, \`total_amount\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `sri-${id}-${i}`, id, i, li.productId || null, li.packageId || null, li.isPackage ? 1 : 0,
            li.description, li.hsnCode, li.unit, li.baseQuantity, li.baseUnit, li.conversionFactor, pkgCompsJson,
            li.originalQuantity, li.quantity, li.rate, li.taxableAmount, li.gstRate,
            li.cgstAmount, li.sgstAmount, li.igstAmount, li.taxAmount, li.totalAmount
          ]
        );
        if (restockInventory) {
          if (li.isPackage && Array.isArray(li.packageComponents) && li.packageComponents.length > 0) {
            for (const comp of li.packageComponents) {
              const cid = String(comp?.productId || '').trim();
              if (!cid) continue;
              const compBase = roundQty4((Number(comp.baseQuantity ?? comp.quantity) || 0) * li.quantity);
              await this.adjustProductStockTx(conn, {
                productId: cid,
                deltaQty: compBase,
                warehouseId,
                warehouseName,
                movementType: 'SALES_RETURN',
                referenceNumber: returnNumber,
                referenceId: id,
                notes: `Package "${li.description}" returned (${returnNumber}) against ${inv.invoice_number}`,
                actorName,
                unit: String(comp.baseUnit || comp.unit || 'NOS'),
                enteredQuantity: roundQty4((Number(comp.quantity) || 0) * li.quantity),
                enteredUnit: String(comp.unit || comp.baseUnit || 'NOS'),
                conversionFactor: Number(comp.conversionFactor || 1) || 1,
                packageId: li.packageId || '',
                packageName: li.description
              });
            }
          } else if (li.productId) {
            const deltaBase = roundQty4(li.quantity * (li.conversionFactor || 1));
            await this.adjustProductStockTx(conn, {
              productId: li.productId,
              deltaQty: deltaBase,
              warehouseId,
              warehouseName,
              movementType: 'SALES_RETURN',
              referenceNumber: returnNumber,
              referenceId: id,
              notes: `Sales Return ${returnNumber} against ${inv.invoice_number}`,
              actorName,
              unit: li.baseUnit || li.unit,
              enteredQuantity: li.quantity,
              enteredUnit: li.unit,
              conversionFactor: li.conversionFactor || 1
            });
          }
        }
      }

      // 4. Update source invoice returned/refunded/balance/status
      const nextReturned = round2(invReturned + totalAmount);
      const nextRefunded = round2(invRefunded + refundAmount);
      const nextNetPaid = round2(Math.max(0, invPaid - nextRefunded));
      const nextBalance = round2(Math.max(0, invTotal - nextReturned - nextNetPaid));

      if (targetType === 'CUSTOMER_INVOICE') {
        const nextStatus = nextBalance <= 0.01 ? 'PAID' : (nextNetPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
        await conn.query(
          'UPDATE `solar_sales_invoices` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
          [nextReturned, nextRefunded, nextBalance, nextStatus, inv.id]
        );
        if (projectId) {
          await conn.query('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?', [projectId]).catch(() => {});
        }
      } else {
        const dueDate = toSqlDate(inv.due_date) || '';
        const today = todaySql();
        const nextStatus =
          nextBalance <= 0.01 && invTotal > 0
            ? 'PAID'
            : nextNetPaid > 0.01
            ? 'PARTIALLY_PAID'
            : dueDate && dueDate < today
            ? 'OVERDUE'
            : 'ISSUED';
        await conn.query(
          'UPDATE `solar_vendor_sales_invoices` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
          [nextReturned, nextRefunded, nextBalance, nextStatus, inv.id]
        );
      }

      await this.logAudit(
        conn,
        actor,
        'SALES_RETURNS',
        'CREATE_SALES_RETURN',
        id,
        returnNumber,
        `Recorded ${returnMode} Credit Note ${returnNumber} (₹${totalAmount.toFixed(2)}${refundAmount > 0 ? `, Refund ₹${refundAmount.toFixed(2)}` : ''}) against ${inv.invoice_number}`
      );
      await conn.commit();
      return { id, returnNumber, returnMode, totalAmount, refundAmount, creditJournalEntryId, refundJournalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deleteSalesReturn(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_sales_returns` WHERE `id` = ? FOR UPDATE', [id]);
      const sr = rows?.[0];
      if (!sr) {
        const err: any = new Error('Sales return not found.');
        err.statusCode = 404;
        throw err;
      }
      await this.assertNotLockedDate(conn, toSqlDate(sr.return_date) || todaySql());

      const [items]: any = await conn.query('SELECT * FROM `solar_sales_return_items` WHERE `return_id` = ?', [id]);
      const actorName = String(actor?.name || actor?.email || 'Admin');

      if (sr.restock_inventory && String(sr.return_mode || 'PRODUCT_ONLY').toUpperCase() !== 'FINANCIAL_ONLY') {
        for (const li of items || []) {
          let pkgComps: any[] = [];
          try {
            if (li.package_components_json) {
              const p = JSON.parse(li.package_components_json);
              if (Array.isArray(p)) pkgComps = p;
            }
          } catch {}
          if (Boolean(li.is_package) && pkgComps.length > 0) {
            for (const comp of pkgComps) {
              const cid = String(comp?.productId || '').trim();
              if (!cid) continue;
              const deltaBase = roundQty4((Number(comp.baseQuantity ?? comp.quantity) || 0) * Number(li.quantity || 0));
              await this.adjustProductStockTx(conn, {
                productId: cid,
                deltaQty: -deltaBase,
                warehouseId: sr.warehouse_id || '',
                warehouseName: sr.warehouse_name || '',
                movementType: 'SALES_RETURN',
                referenceNumber: `REV-${sr.return_number}`,
                referenceId: `${id}-REV`,
                notes: `Reversed Package Return ${sr.return_number}`,
                actorName
              });
            }
          } else if (li.product_id) {
            const factor = Number(li.conversion_factor || 1) || 1;
            const deltaBase = roundQty4(Number(li.quantity || 0) * factor);
            await this.adjustProductStockTx(conn, {
              productId: li.product_id,
              deltaQty: -deltaBase,
              warehouseId: sr.warehouse_id || '',
              warehouseName: sr.warehouse_name || '',
              movementType: 'SALES_RETURN',
              referenceNumber: `REV-${sr.return_number}`,
              referenceId: `${id}-REV`,
              notes: `Reversed Sales Return ${sr.return_number}`,
              actorName
            });
          }
        }
        await conn.query('DELETE FROM `solar_stock_movements` WHERE `reference_id` IN (?, ?)', [id, `${id}-REV`]);
      }

      if (sr.bank_account_id && Number(sr.refund_amount || 0) > 0) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
          [round2(Number(sr.refund_amount || 0)), sr.bank_account_id]
        );
      }

      const retAmt = round2(Number(sr.total_amount || 0));
      const refAmt = round2(Number(sr.refund_amount || 0));

      if (sr.target_type === 'VENDOR_INVOICE') {
        const [invRows]: any = await conn.query('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE', [sr.invoice_id]);
        const inv = invRows?.[0];
        if (inv) {
          const total = round2(Number(inv.total_amount || 0));
          const paid = round2(Number(inv.paid_amount || 0));
          const nextReturned = round2(Math.max(0, Number(inv.returned_amount || 0) - retAmt));
          const nextRefunded = round2(Math.max(0, Number(inv.refunded_amount || 0) - refAmt));
          const nextNetPaid = round2(Math.max(0, paid - nextRefunded));
          const nextBal = round2(Math.max(0, total - nextReturned - nextNetPaid));
          const dueDate = toSqlDate(inv.due_date) || '';
          const today = todaySql();
          const nextStatus =
            nextBal <= 0.01 && total > 0
              ? 'PAID'
              : nextNetPaid > 0.01
              ? 'PARTIALLY_PAID'
              : dueDate && dueDate < today
              ? 'OVERDUE'
              : 'ISSUED';
          await conn.query(
            'UPDATE `solar_vendor_sales_invoices` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
            [nextReturned, nextRefunded, nextBal, nextStatus, inv.id]
          );
        }
      } else {
        const [invRows]: any = await conn.query('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE', [sr.invoice_id]);
        const inv = invRows?.[0];
        if (inv) {
          const total = round2(Number(inv.total_amount || 0));
          const paid = round2(Number(inv.paid_amount || 0));
          const nextReturned = round2(Math.max(0, Number(inv.returned_amount || 0) - retAmt));
          const nextRefunded = round2(Math.max(0, Number(inv.refunded_amount || 0) - refAmt));
          const nextNetPaid = round2(Math.max(0, paid - nextRefunded));
          const nextBal = round2(Math.max(0, total - nextReturned - nextNetPaid));
          const nextStatus = nextBal <= 0.01 ? 'PAID' : (nextNetPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
          await conn.query(
            'UPDATE `solar_sales_invoices` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
            [nextReturned, nextRefunded, nextBal, nextStatus, inv.id]
          );
        }
      }

      const jeIds = [sr.credit_journal_entry_id, sr.refund_journal_entry_id].filter(Boolean);
      if (jeIds.length > 0) {
        const placeholders = jeIds.map(() => '?').join(',');
        await conn.query(`DELETE FROM \`solar_acc_journal_entries\` WHERE \`id\` IN (${placeholders})`, jeIds);
        await this.recalculateAccountBalances(conn);
      }

      await conn.query('DELETE FROM `solar_sales_returns` WHERE `id` = ?', [id]);
      await this.logAudit(
        conn,
        actor,
        'SALES_RETURNS',
        'DELETE_SALES_RETURN',
        id,
        sr.return_number,
        `Deleted & reversed Sales Return ${sr.return_number} (₹${retAmt.toFixed(2)})`
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // PURCHASE RETURNS (DEBIT NOTES + INVENTORY DEDUCTION + VENDOR REFUND + GL)
  // ==========================================================
  public async getPurchaseReturns(pool: mysql.Pool): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_purchase_returns` ORDER BY `return_date` DESC, `created_at` DESC');
    if (!rows || rows.length === 0) return [];
    const [itemRows]: any = await pool.query('SELECT * FROM `solar_purchase_return_items` ORDER BY `line_order` ASC, `id` ASC');
    const itemsByReturn = new Map<string, any[]>();
    for (const it of itemRows || []) {
      const list = itemsByReturn.get(it.return_id) || [];
      list.push({
        id: it.id,
        productId: it.product_id || undefined,
        description: it.description,
        hsnCode: it.hsn_code || '',
        unit: it.unit || 'Nos',
        originalQuantity: Number(it.original_quantity) || 0,
        quantity: Number(it.quantity) || 0,
        rate: Number(it.rate) || 0,
        taxableAmount: Number(it.taxable_amount) || 0,
        gstRate: Number(it.gst_rate) || 0,
        cgstAmount: Number(it.cgst_amount) || 0,
        sgstAmount: Number(it.sgst_amount) || 0,
        igstAmount: Number(it.igst_amount) || 0,
        taxAmount: Number(it.tax_amount) || 0,
        totalAmount: Number(it.total_amount) || 0
      });
      itemsByReturn.set(it.return_id, list);
    }
    return (rows || []).map((r: any) => ({
      id: r.id,
      returnNumber: r.return_number,
      returnDate: toSqlDate(r.return_date) || '',
      purchaseOrderId: r.purchase_order_id,
      poNumber: r.po_number || '',
      vendorBillId: r.vendor_bill_id || '',
      vendorId: r.vendor_id || '',
      vendorName: r.vendor_name,
      projectId: r.project_id || '',
      projectTitle: r.project_title || '',
      reason: r.reason || '',
      notes: r.notes || '',
      warehouseId: r.warehouse_id || '',
      warehouseName: r.warehouse_name || '',
      deductInventory: Boolean(r.deduct_inventory),
      items: itemsByReturn.get(r.id) || [],
      subtotal: Number(r.subtotal) || 0,
      cgstAmount: Number(r.cgst_amount) || 0,
      sgstAmount: Number(r.sgst_amount) || 0,
      igstAmount: Number(r.igst_amount) || 0,
      taxAmount: Number(r.tax_amount) || 0,
      totalAmount: Number(r.total_amount) || 0,
      settlementMode: r.settlement_mode === 'VENDOR_REFUND' ? 'VENDOR_REFUND' : 'DEBIT_NOTE',
      refundAmount: Number(r.refund_amount) || 0,
      bankAccountId: r.bank_account_id || '',
      bankAccountName: r.bank_account_name || '',
      debitJournalEntryId: r.debit_journal_entry_id || '',
      refundJournalEntryId: r.refund_journal_entry_id || '',
      status: r.status || 'POSTED',
      createdBy: r.created_by || '',
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  public async createPurchaseReturn(pool: mysql.Pool, payload: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const poId = String(payload?.purchaseOrderId || '').trim();
    if (!poId) {
      const err: any = new Error('Source Purchase Order is required.');
      err.statusCode = 400;
      throw err;
    }
    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const submittedItems = rawItems.filter((it: any) => Number(it?.quantity || 0) > 0);
    if (submittedItems.length === 0) {
      const err: any = new Error('Specify return quantity greater than 0 for at least one line item.');
      err.statusCode = 400;
      throw err;
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const settings = await this.getSettingsRow(conn);
      const returnDate = toSqlDate(payload?.returnDate) || todaySql();
      await this.assertNotLockedDate(conn, returnDate);

      const [poRows]: any = await conn.query('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE', [poId]);
      const po = poRows?.[0];
      if (!po) {
        const err: any = new Error('Purchase order not found.');
        err.statusCode = 404;
        throw err;
      }
      const poStatus = String(po.status || 'ISSUED').toUpperCase();
      if (poStatus === 'CANCELLED' || poStatus === 'DRAFT') {
        const err: any = new Error(`Cannot record purchase return against a ${poStatus} purchase order.`);
        err.statusCode = 400;
        throw err;
      }

      let origItems: any[] = [];
      try {
        origItems = po.items_json ? JSON.parse(po.items_json) : [];
      } catch {
        origItems = [];
      }
      const anyReceived = origItems.some((it: any) => Number(it?.receivedQuantity || 0) > 0);
      const poEffGst = Number(po.subtotal || 0) > 0 ? round2((Number(po.gst_amount || 0) / Number(po.subtotal)) * 100) : 18;

      const [prevItemRows]: any = await conn.query(
        `SELECT pri.\`product_id\`, pri.\`description\`, SUM(pri.\`quantity\`) AS prev_qty
         FROM \`solar_purchase_return_items\` pri
         INNER JOIN \`solar_purchase_returns\` pr ON pr.\`id\` = pri.\`return_id\`
         WHERE pr.\`purchase_order_id\` = ? AND pr.\`status\` = 'POSTED'
         GROUP BY pri.\`product_id\`, pri.\`description\``,
        [poId]
      );
      const prevByKey = new Map<string, number>();
      for (const r of prevItemRows || []) {
        const key = r.product_id ? `pid:${r.product_id}` : `desc:${String(r.description || '').trim().toLowerCase()}`;
        prevByKey.set(key, (prevByKey.get(key) || 0) + (Number(r.prev_qty) || 0));
      }

      let subtotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      const computedLines: any[] = [];

      for (const subItem of submittedItems) {
        const reqPid = String(subItem?.productId || '').trim();
        const reqDesc = String(subItem?.description || '').trim();
        const qty = Math.round(Number(subItem.quantity) * 1000) / 1000;
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const match = origItems.find((oi: any) =>
          (reqPid && String(oi.productId || '') === reqPid) ||
          (reqDesc && String(oi.productName || oi.description || oi.name || '').trim().toLowerCase() === reqDesc.toLowerCase())
        );
        if (!match) {
          const err: any = new Error(`Return item "${reqDesc || reqPid}" does not match any line item on PO ${po.po_number}.`);
          err.statusCode = 400;
          throw err;
        }

        const baseQty = anyReceived
          ? Number(match.receivedQuantity || 0)
          : Number(match.orderedQuantity ?? match.quantity ?? 0);
        const itemKey = (match.productId || reqPid)
          ? `pid:${match.productId || reqPid}`
          : `desc:${String(match.productName || match.description || match.name || reqDesc).trim().toLowerCase()}`;
        const prevQty = prevByKey.get(itemKey) || 0;
        const maxRemainingQty = Math.round(Math.max(0, baseQty - prevQty) * 1000) / 1000;
        if (qty > maxRemainingQty + 0.001) {
          const err: any = new Error(
            `Return quantity (${qty}) for "${match.productName || match.description || reqDesc}" exceeds remaining returnable quantity (${maxRemainingQty}).`
          );
          err.statusCode = 400;
          throw err;
        }
        prevByKey.set(itemKey, prevQty + qty);

        const rate = round2(Number(match.unitPrice ?? match.rate ?? 0));
        const lineTaxable = round2(qty * rate);
        const gstRate = Number(match.gstRate ?? match.taxRatePercent ?? poEffGst);
        const lineTax = round2((lineTaxable * gstRate) / 100);
        const lineCgst = round2(lineTax / 2);
        const lineSgst = round2(lineTax - lineCgst);
        const lineTotal = round2(lineTaxable + lineTax);

        subtotal = round2(subtotal + lineTaxable);
        cgstTotal = round2(cgstTotal + lineCgst);
        sgstTotal = round2(sgstTotal + lineSgst);

        computedLines.push({
          productId: match.productId || reqPid || null,
          description: String(match.productName || match.description || match.name || reqDesc),
          hsnCode: String(match.hsnCode || ''),
          unit: String(match.unit || 'Nos'),
          originalQuantity: baseQty,
          quantity: qty,
          rate,
          taxableAmount: lineTaxable,
          gstRate,
          cgstAmount: lineCgst,
          sgstAmount: lineSgst,
          igstAmount: 0,
          taxAmount: lineTax,
          totalAmount: lineTotal
        });
      }

      if (computedLines.length === 0) {
        const err: any = new Error('No valid returnable line items found.');
        err.statusCode = 400;
        throw err;
      }

      const taxAmount = round2(cgstTotal + sgstTotal);
      const totalAmount = round2(subtotal + taxAmount);

      const poTotal = round2(Number(po.total_amount || 0));
      const poPaid = round2(Number(po.paid_amount || 0));
      const poReturned = round2(Number(po.returned_amount || 0));
      const poRefunded = round2(Number(po.refunded_amount || 0));
      const remainingReturnValue = round2(Math.max(0, poTotal - poReturned));
      if (totalAmount > remainingReturnValue + 0.05) {
        const err: any = new Error(`Return total (₹${totalAmount.toFixed(2)}) exceeds remaining non-returned PO value (₹${remainingReturnValue.toFixed(2)}).`);
        err.statusCode = 400;
        throw err;
      }

      const settlementMode = payload?.settlementMode === 'VENDOR_REFUND' ? 'VENDOR_REFUND' : 'DEBIT_NOTE';
      const refundAmount = settlementMode === 'VENDOR_REFUND' ? round2(Number(payload?.refundAmount ?? totalAmount)) : 0;
      const netPaidSoFar = round2(Math.max(0, poPaid - poRefunded));

      let bank: any = null;
      let bankCoaId = '';
      const requestedBankId = String(payload?.bankAccountId || '').trim();
      if (settlementMode === 'VENDOR_REFUND') {
        if (netPaidSoFar <= 0) {
          const err: any = new Error('Cannot record a vendor refund because no net payment has been made on this PO. Use Debit Note adjustment instead.');
          err.statusCode = 400;
          throw err;
        }
        if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
          const err: any = new Error('Refund amount must be greater than zero for Vendor Refund settlement.');
          err.statusCode = 400;
          throw err;
        }
        if (refundAmount > totalAmount + 0.01) {
          const err: any = new Error(`Refund amount (₹${refundAmount.toFixed(2)}) cannot exceed Debit Note total (₹${totalAmount.toFixed(2)}).`);
          err.statusCode = 400;
          throw err;
        }
        if (refundAmount > netPaidSoFar + 0.01) {
          const err: any = new Error(`Refund amount (₹${refundAmount.toFixed(2)}) exceeds net paid amount available for refund (₹${netPaidSoFar.toFixed(2)}).`);
          err.statusCode = 400;
          throw err;
        }
        const resolved = await this.resolveBankAccountTx(conn, requestedBankId, settings);
        bank = resolved.bank;
        bankCoaId = resolved.coaId;
      } else if (requestedBankId) {
        const [bankRows]: any = await conn.query(
          'SELECT `id`, `account_name` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1',
          [requestedBankId]
        );
        if (bankRows?.[0]) {
          bank = bankRows[0];
        }
      }

      const bill = await this.ensurePurchaseOrderBillTx(conn, po, settings, actor);

      const id = `pr-${Date.now()}-${randHex(3)}`;
      const returnNumber = String(payload?.returnNumber || `DN-${returnDate.slice(0, 4)}-${randDigits(4)}`).trim();
      const deductInventory = payload?.deductInventory !== false;
      const warehouseId = String(payload?.warehouseId || po.warehouse_id || '').trim();
      const warehouseName = String(payload?.warehouseName || po.warehouse_name || '').trim();
      const actorName = String(actor?.name || actor?.email || 'Admin');

      // Deduct stock first if enabled so insufficient stock aborts cleanly before GL posting
      if (deductInventory) {
        for (const li of computedLines) {
          if (li.productId) {
            await this.adjustProductStockTx(conn, {
              productId: li.productId,
              deltaQty: -li.quantity,
              warehouseId,
              warehouseName,
              movementType: 'PURCHASE_RETURN',
              referenceNumber: returnNumber,
              referenceId: id,
              notes: `Purchase Return ${returnNumber} to ${po.vendor_name} (PO ${po.po_number})`,
              actorName
            });
          }
        }
      }

      // 1. Post Debit Note Journal Entry: Dr AP / Cr COGS (+ Cr Input GST ITC)
      const dnLines: any[] = [
        {
          accountId: settings.default_ap_account_id || 'acc-2010',
          description: `Debit Note ${returnNumber} - ${po.vendor_name} (PO ${po.po_number})`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: totalAmount,
          credit: 0
        },
        {
          accountId: settings.default_cogs_account_id || 'acc-5010',
          description: `Purchase Return ${returnNumber} - Material Credit`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: 0,
          credit: subtotal
        }
      ];
      if (taxAmount > 0) {
        dnLines.push({
          accountId: settings.default_input_gst_account_id || 'acc-1150',
          description: `Input GST ITC Reversal - ${returnNumber}`,
          projectId: po.project_id || '',
          projectTitle: po.project_title || '',
          partyType: 'VENDOR',
          partyId: po.vendor_id || '',
          partyName: po.vendor_name || '',
          debit: 0,
          credit: taxAmount
        });
      }

      const debitJournalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: returnDate,
          referenceType: 'PURCHASE_RETURN',
          referenceId: id,
          referenceNumber: returnNumber,
          narration: `Purchase Return ${returnNumber} against PO ${po.po_number} (${po.vendor_name})`,
          status: 'POSTED',
          lines: dnLines
        },
        actor
      );

      // 2. Optional Vendor Refund Journal Entry + Bank Balance increase
      let refundJournalEntryId = '';
      if (settlementMode === 'VENDOR_REFUND' && bank && refundAmount > 0) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
          [refundAmount, bank.id]
        );
        refundJournalEntryId = await this.insertAndPostJournalTx(
          conn,
          {
            entryDate: returnDate,
            referenceType: 'PURCHASE_RETURN_REFUND',
            referenceId: id,
            referenceNumber: returnNumber,
            narration: `Vendor Refund ${returnNumber} from ${po.vendor_name} into ${bank.account_name}`,
            status: 'POSTED',
            lines: [
              {
                accountId: bankCoaId,
                description: `Vendor refund received in ${bank.account_name}`,
                projectId: po.project_id || '',
                projectTitle: po.project_title || '',
                partyType: 'VENDOR',
                partyId: po.vendor_id || '',
                partyName: po.vendor_name || '',
                bankAccountId: bank.id,
                debit: refundAmount,
                credit: 0
              },
              {
                accountId: settings.default_ap_account_id || 'acc-2010',
                description: `Vendor refund adjustment ${returnNumber} - ${po.vendor_name}`,
                projectId: po.project_id || '',
                projectTitle: po.project_title || '',
                partyType: 'VENDOR',
                partyId: po.vendor_id || '',
                partyName: po.vendor_name || '',
                debit: 0,
                credit: refundAmount
              }
            ]
          },
          actor
        );
      }

      // 3. Persist Purchase Return header & lines
      await conn.query(
        `INSERT INTO \`solar_purchase_returns\`
         (\`id\`, \`return_number\`, \`return_date\`, \`purchase_order_id\`, \`po_number\`, \`vendor_bill_id\`, \`vendor_id\`, \`vendor_name\`, \`project_id\`, \`project_title\`, \`reason\`, \`notes\`, \`warehouse_id\`, \`warehouse_name\`, \`deduct_inventory\`, \`subtotal\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`tax_amount\`, \`total_amount\`, \`settlement_mode\`, \`refund_amount\`, \`bank_account_id\`, \`bank_account_name\`, \`debit_journal_entry_id\`, \`refund_journal_entry_id\`, \`status\`, \`created_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?)`,
        [
          id, returnNumber, returnDate, po.id, po.po_number, bill?.id || '', po.vendor_id || '', po.vendor_name || 'Vendor',
          po.project_id || '', po.project_title || '', String(payload?.reason || '').trim(), String(payload?.notes || '').trim(),
          warehouseId, warehouseName, deductInventory ? 1 : 0, subtotal, cgstTotal, sgstTotal, 0, taxAmount, totalAmount,
          settlementMode, refundAmount, bank?.id || '', bank?.account_name || '', debitJournalEntryId, refundJournalEntryId, actorName
        ]
      );

      for (let i = 0; i < computedLines.length; i++) {
        const li = computedLines[i];
        await conn.query(
          `INSERT INTO \`solar_purchase_return_items\`
           (\`id\`, \`return_id\`, \`line_order\`, \`product_id\`, \`description\`, \`hsn_code\`, \`unit\`, \`original_quantity\`, \`quantity\`, \`rate\`, \`taxable_amount\`, \`gst_rate\`, \`cgst_amount\`, \`sgst_amount\`, \`igst_amount\`, \`tax_amount\`, \`total_amount\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `pri-${id}-${i}`, id, i, li.productId || null, li.description, li.hsnCode, li.unit,
            li.originalQuantity, li.quantity, li.rate, li.taxableAmount, li.gstRate,
            li.cgstAmount, li.sgstAmount, li.igstAmount, li.taxAmount, li.totalAmount
          ]
        );
      }

      // 4. Update PO and linked Vendor Bill balances
      const nextReturned = round2(poReturned + totalAmount);
      const nextRefunded = round2(poRefunded + refundAmount);
      const nextNetPaid = round2(Math.max(0, poPaid - nextRefunded));
      const nextBalance = round2(Math.max(0, poTotal - nextReturned - nextNetPaid));
      const nextPoPayStatus = nextBalance <= 0.01 && poTotal > 0 ? 'PAID' : (nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : 'PENDING');

      await conn.query(
        'UPDATE `solar_purchase_orders` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
        [nextReturned, nextRefunded, nextBalance, nextPoPayStatus, po.id]
      );

      if (bill) {
        const bTotal = round2(Number(bill.total_amount || 0));
        const bPaid = round2(Number(bill.paid_amount || 0));
        const bNextReturned = round2(Number(bill.returned_amount || 0) + totalAmount);
        const bNextRefunded = round2(Number(bill.refunded_amount || 0) + refundAmount);
        const bNextNetPaid = round2(Math.max(0, bPaid - bNextRefunded));
        const bNextBalance = round2(Math.max(0, bTotal - bNextReturned - bNextNetPaid));
        const nextBillStatus = bNextBalance <= 0.01 && bTotal > 0 ? 'PAID' : (bNextNetPaid > 0.01 ? 'PARTIAL' : 'OPEN');
        await conn.query(
          'UPDATE `solar_acc_vendor_bills` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
          [bNextReturned, bNextRefunded, bNextBalance, nextBillStatus, bill.id]
        );
      }

      await this.logAudit(
        conn,
        actor,
        'PURCHASE_RETURNS',
        'CREATE_PURCHASE_RETURN',
        id,
        returnNumber,
        `Recorded Purchase Return ${returnNumber} (₹${totalAmount.toFixed(2)}${refundAmount > 0 ? `, Vendor Refund ₹${refundAmount.toFixed(2)}` : ''}) for PO ${po.po_number}`
      );
      await conn.commit();
      return { id, returnNumber, totalAmount, refundAmount, debitJournalEntryId, refundJournalEntryId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async deletePurchaseReturn(pool: mysql.Pool, id: string, actor: any): Promise<void> {
    await this.ensureAccountingSchema(pool);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows]: any = await conn.query('SELECT * FROM `solar_purchase_returns` WHERE `id` = ? FOR UPDATE', [id]);
      const pr = rows?.[0];
      if (!pr) {
        const err: any = new Error('Purchase return not found.');
        err.statusCode = 404;
        throw err;
      }
      await this.assertNotLockedDate(conn, toSqlDate(pr.return_date) || todaySql());

      const [items]: any = await conn.query('SELECT * FROM `solar_purchase_return_items` WHERE `return_id` = ?', [id]);
      const actorName = String(actor?.name || actor?.email || 'Admin');

      if (pr.deduct_inventory) {
        for (const li of items || []) {
          if (li.product_id) {
            await this.adjustProductStockTx(conn, {
              productId: li.product_id,
              deltaQty: Number(li.quantity || 0),
              warehouseId: pr.warehouse_id || '',
              warehouseName: pr.warehouse_name || '',
              movementType: 'PURCHASE_RETURN',
              referenceNumber: `REV-${pr.return_number}`,
              referenceId: `${id}-REV`,
              notes: `Reversed Purchase Return ${pr.return_number}`,
              actorName
            });
          }
        }
        await conn.query('DELETE FROM `solar_stock_movements` WHERE `reference_id` IN (?, ?)', [id, `${id}-REV`]);
      }

      if (pr.bank_account_id && Number(pr.refund_amount || 0) > 0) {
        await conn.query(
          'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
          [round2(Number(pr.refund_amount || 0)), pr.bank_account_id]
        );
      }

      const retAmt = round2(Number(pr.total_amount || 0));
      const refAmt = round2(Number(pr.refund_amount || 0));

      const [poRows]: any = await conn.query('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE', [pr.purchase_order_id]);
      const po = poRows?.[0];
      if (po) {
        const total = round2(Number(po.total_amount || 0));
        const paid = round2(Number(po.paid_amount || 0));
        const nextReturned = round2(Math.max(0, Number(po.returned_amount || 0) - retAmt));
        const nextRefunded = round2(Math.max(0, Number(po.refunded_amount || 0) - refAmt));
        const nextNetPaid = round2(Math.max(0, paid - nextRefunded));
        const nextBal = round2(Math.max(0, total - nextReturned - nextNetPaid));
        const nextStatus = nextBal <= 0.01 && total > 0 ? 'PAID' : (nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : 'PENDING');
        await conn.query(
          'UPDATE `solar_purchase_orders` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `payment_status` = ? WHERE `id` = ?',
          [nextReturned, nextRefunded, nextBal, nextStatus, po.id]
        );
      }

      if (pr.vendor_bill_id) {
        const [billRows]: any = await conn.query('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? FOR UPDATE', [pr.vendor_bill_id]);
        const bill = billRows?.[0];
        if (bill) {
          const total = round2(Number(bill.total_amount || 0));
          const paid = round2(Number(bill.paid_amount || 0));
          const nextReturned = round2(Math.max(0, Number(bill.returned_amount || 0) - retAmt));
          const nextRefunded = round2(Math.max(0, Number(bill.refunded_amount || 0) - refAmt));
          const nextNetPaid = round2(Math.max(0, paid - nextRefunded));
          const nextBal = round2(Math.max(0, total - nextReturned - nextNetPaid));
          const nextBillStatus = nextBal <= 0.01 && total > 0 ? 'PAID' : (nextNetPaid > 0.01 ? 'PARTIAL' : 'OPEN');
          await conn.query(
            'UPDATE `solar_acc_vendor_bills` SET `returned_amount` = ?, `refunded_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?',
            [nextReturned, nextRefunded, nextBal, nextBillStatus, bill.id]
          );
        }
      }

      const jeIds = [pr.debit_journal_entry_id, pr.refund_journal_entry_id].filter(Boolean);
      if (jeIds.length > 0) {
        const placeholders = jeIds.map(() => '?').join(',');
        await conn.query(`DELETE FROM \`solar_acc_journal_entries\` WHERE \`id\` IN (${placeholders})`, jeIds);
        await this.recalculateAccountBalances(conn);
      }

      await conn.query('DELETE FROM `solar_purchase_returns` WHERE `id` = ?', [id]);
      await this.logAudit(
        conn,
        actor,
        'PURCHASE_RETURNS',
        'DELETE_PURCHASE_RETURN',
        id,
        pr.return_number,
        `Deleted & reversed Purchase Return ${pr.return_number} (₹${retAmt.toFixed(2)})`
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  private mapSuspenseRows(
    suspenseRows: any[],
    transferRows: any[],
    accounts: any[],
    bankAccounts: any[],
    entryNumberMap: Map<string, string>
  ): any[] {
    const accMeta = new Map<string, { code: string; name: string }>();
    for (const a of accounts || []) {
      accMeta.set(a.id, { code: a.code || '', name: a.name || '' });
    }
    const bankNameMap = new Map<string, string>();
    for (const b of bankAccounts || []) {
      bankNameMap.set(b.id, b.account_name || '');
    }

    const transfersBySuspense = new Map<string, any[]>();
    for (const t of transferRows || []) {
      const settMeta = accMeta.get(t.settlement_account_id);
      const item = {
        id: t.id,
        suspenseId: t.suspense_id,
        transferNumber: t.transfer_number,
        transferDate: toSqlDate(t.transfer_date) || '',
        amount: round2(Number(t.amount || 0)),
        bankAccountId: t.bank_account_id,
        bankAccountName: t.bank_account_name || bankNameMap.get(t.bank_account_id) || t.bank_account_id,
        verifiedPartyType: t.verified_party_type || 'OTHER',
        verifiedPartyId: t.verified_party_id || '',
        verifiedPartyName: t.verified_party_name || '',
        settlementAccountId: t.settlement_account_id || 'acc-2300',
        settlementAccountCode: settMeta?.code || '',
        settlementAccountName: settMeta?.name || '',
        transactionReference: t.transaction_reference || '',
        originalReference: t.original_reference || '',
        remarks: t.remarks || '',
        journalEntryId: t.journal_entry_id || '',
        journalEntryNumber: entryNumberMap.get(t.journal_entry_id) || '',
        verifiedBy: t.verified_by || '',
        createdAt: t.created_at
      };
      const arr = transfersBySuspense.get(t.suspense_id) || [];
      arr.push(item);
      transfersBySuspense.set(t.suspense_id, arr);
    }

    return (suspenseRows || []).map((s: any) => ({
      id: s.id,
      suspenseNumber: s.suspense_number,
      transactionDate: toSqlDate(s.transaction_date) || '',
      amount: round2(Number(s.amount || 0)),
      transferredAmount: round2(Number(s.transferred_amount || 0)),
      remainingAmount: round2(Number(s.remaining_amount || 0)),
      paymentReference: s.payment_reference || '',
      senderInfo: s.sender_info || '',
      partyType: s.party_type || 'UNKNOWN',
      partyId: s.party_id || '',
      partyName: s.party_name || '',
      remarks: s.remarks || '',
      suspenseAccountId: s.suspense_account_id || 'acc-2400',
      clearingAccountId: s.clearing_account_id || 'acc-1090',
      receiptJournalId: s.receipt_journal_id || '',
      receiptJournalNumber: entryNumberMap.get(s.receipt_journal_id) || '',
      status: s.status || 'PENDING',
      transfers: transfersBySuspense.get(s.id) || [],
      createdBy: s.created_by || '',
      resolvedAt: s.resolved_at || null,
      createdAt: s.created_at,
      updatedAt: s.updated_at
    }));
  }

  private async resolveSuspenseControlAccountsTx(
    conn: mysql.PoolConnection,
    settings: any
  ): Promise<{ suspenseAccountId: string; clearingAccountId: string }> {
    const pickOrSeed = async (
      preferredId: string,
      fallbackCode: string,
      expectedGroup: 'ASSET' | 'LIABILITY',
      defId: string
    ): Promise<string> => {
      const [rows]: any = await conn.query(
        'SELECT `id`, `account_type`, `is_active` FROM `solar_acc_accounts` WHERE `id` = ? OR `code` = ? LIMIT 1',
        [preferredId, fallbackCode]
      );
      if (rows?.[0]?.id) {
        if (rows[0].is_active === 0) {
          await conn.query('UPDATE `solar_acc_accounts` SET `is_active` = 1 WHERE `id` = ?', [rows[0].id]);
        }
        return rows[0].id;
      }
      const def = DEFAULT_COA.find(a => a.id === defId)!;
      await conn.query(
        `INSERT IGNORE INTO \`solar_acc_accounts\` (\`id\`, \`code\`, \`name\`, \`account_type\`, \`sub_type\`, \`description\`, \`opening_balance\`, \`current_balance\`, \`is_system\`, \`is_active\`)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, 1)`,
        [def.id, def.code, def.name, expectedGroup, def.sub_type, def.description]
      );
      return def.id;
    };

    const suspenseAccountId = await pickOrSeed(
      settings.default_suspense_account_id || 'acc-2400',
      '2400',
      'LIABILITY',
      'acc-2400'
    );
    const clearingAccountId = await pickOrSeed(
      settings.default_suspense_clearing_account_id || 'acc-1090',
      '1090',
      'ASSET',
      'acc-1090'
    );
    return { suspenseAccountId, clearingAccountId };
  }

  public async getSuspenseEntries(pool: mysql.Pool, statusFilter?: string): Promise<any[]> {
    await this.ensureAccountingSchema(pool);
    const cleanStatus = String(statusFilter || '').trim().toUpperCase();
    const hasFilter = ['PENDING', 'PARTIALLY_RESOLVED', 'RESOLVED'].includes(cleanStatus);

    const [
      [suspenseRows],
      [transferRows],
      [accounts],
      [bankAccounts],
      [entries]
    ]: any = await Promise.all([
      hasFilter
        ? pool.query(
            'SELECT * FROM `solar_acc_suspense_entries` WHERE `status` = ? ORDER BY `transaction_date` DESC, `created_at` DESC',
            [cleanStatus]
          )
        : pool.query('SELECT * FROM `solar_acc_suspense_entries` ORDER BY `transaction_date` DESC, `created_at` DESC'),
      pool.query('SELECT * FROM `solar_acc_suspense_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC'),
      pool.query('SELECT `id`, `code`, `name` FROM `solar_acc_accounts`'),
      pool.query('SELECT `id`, `account_name` FROM `solar_acc_bank_accounts`'),
      pool.query("SELECT `id`, `entry_number` FROM `solar_acc_journal_entries` WHERE `reference_type` IN ('SUSPENSE_RECEIPT', 'SUSPENSE_TRANSFER')")
    ]);

    const entryNumberMap = new Map<string, string>();
    for (const e of entries || []) {
      entryNumberMap.set(e.id, e.entry_number || '');
    }
    return this.mapSuspenseRows(
      suspenseRows || [],
      transferRows || [],
      accounts || [],
      bankAccounts || [],
      entryNumberMap
    );
  }

  public async recordSuspenseReceipt(pool: mysql.Pool, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const amount = round2(data?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw createHttpError('Unidentified receipt amount must be greater than zero.', 400);
    }

    const transactionDate = toSqlDate(data?.transactionDate) || todaySql();
    const paymentReference = String(data?.paymentReference || '').trim().slice(0, 128);
    const senderInfo = String(data?.senderInfo || '').trim().slice(0, 255);
    const remarks = String(data?.remarks || '').trim();
    const rawPartyType = String(data?.partyType || 'UNKNOWN').trim().toUpperCase();
    const partyType = ['UNKNOWN', 'CUSTOMER', 'CREDITOR', 'OTHER'].includes(rawPartyType) ? rawPartyType : 'UNKNOWN';
    let partyId = String(data?.partyId || '').trim().slice(0, 64);
    let partyName = String(data?.partyName || '').trim().slice(0, 255);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await this.assertNotLockedDate(conn, transactionDate);
      const settings = await this.getSettingsRow(conn);
      const { suspenseAccountId, clearingAccountId } = await this.resolveSuspenseControlAccountsTx(conn, settings);

      if (partyType === 'CUSTOMER' && partyId && !partyName) {
        const [cRows]: any = await conn.query('SELECT `name`, `company_name` FROM `solar_customers` WHERE `id` = ? LIMIT 1', [partyId]);
        if (cRows?.[0]) partyName = cRows[0].name || cRows[0].company_name || '';
      } else if (partyType === 'CREDITOR' && partyId && !partyName) {
        const [crRows]: any = await conn.query('SELECT `name` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1', [partyId]);
        if (crRows?.[0]) partyName = crRows[0].name || '';
      }
      if (partyType === 'UNKNOWN' && !partyName) {
        partyId = '';
      }

      const id = `susp-${Date.now()}-${randHex(3)}`;
      const suspenseNumber = `SUSP-${transactionDate.slice(0, 4)}-${randDigits(4)}`;
      const displaySender = senderInfo || partyName || 'Unidentified Sender';
      const narration = `Unidentified Receipt ${suspenseNumber} (${displaySender})${paymentReference ? ` · Ref: ${paymentReference}` : ''}`;

      const receiptJournalId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: transactionDate,
          referenceType: 'SUSPENSE_RECEIPT',
          referenceId: id,
          referenceNumber: paymentReference || suspenseNumber,
          narration,
          status: 'POSTED',
          lines: [
            {
              accountId: clearingAccountId,
              description: `Unidentified funds holding (${displaySender}${paymentReference ? ` · ${paymentReference}` : ''})`,
              partyType: partyType === 'CUSTOMER' || partyType === 'CREDITOR' ? partyType : 'NONE',
              partyId,
              partyName: displaySender,
              debit: amount,
              credit: 0
            },
            {
              accountId: suspenseAccountId,
              description: `Suspense liability credited (${displaySender}${paymentReference ? ` · ${paymentReference}` : ''})`,
              partyType: partyType === 'CUSTOMER' || partyType === 'CREDITOR' ? partyType : 'NONE',
              partyId,
              partyName: displaySender,
              debit: 0,
              credit: amount
            }
          ]
        },
        actor
      );

      const actorName = String(actor?.name || actor?.email || 'Admin');
      await conn.query(
        `INSERT INTO \`solar_acc_suspense_entries\`
         (\`id\`, \`suspense_number\`, \`transaction_date\`, \`amount\`, \`transferred_amount\`, \`remaining_amount\`, \`payment_reference\`, \`sender_info\`, \`party_type\`, \`party_id\`, \`party_name\`, \`remarks\`, \`suspense_account_id\`, \`clearing_account_id\`, \`receipt_journal_id\`, \`status\`, \`created_by\`)
         VALUES (?, ?, ?, ?, 0.00, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
        [
          id,
          suspenseNumber,
          transactionDate,
          amount,
          amount,
          paymentReference,
          senderInfo,
          partyType,
          partyId,
          partyName,
          remarks,
          suspenseAccountId,
          clearingAccountId,
          receiptJournalId,
          actorName
        ]
      );

      await this.logAudit(
        conn,
        actor,
        'SUSPENSE',
        'CREATE_SUSPENSE_RECEIPT',
        id,
        suspenseNumber,
        `Recorded unidentified suspense receipt ${suspenseNumber} of ₹${amount.toFixed(2)} (${displaySender})`,
        { paymentReference, senderInfo, partyType, partyId, partyName, suspenseAccountId, clearingAccountId, receiptJournalId }
      );

      await conn.commit();
      return {
        id,
        suspenseNumber,
        amount,
        remainingAmount: amount,
        status: 'PENDING',
        receiptJournalId
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async transferSuspenseToBank(pool: mysql.Pool, suspenseId: string, data: any, actor: any): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const requestedAmount = round2(data?.amount || 0);
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      throw createHttpError('Transfer amount must be greater than zero.', 400);
    }

    const verifiedPartyName = String(data?.verifiedPartyName || '').trim().slice(0, 255);
    if (verifiedPartyName.length < 2) {
      throw createHttpError('Verified sender / party name is required (minimum 2 characters).', 400);
    }

    const bankAccountId = String(data?.bankAccountId || '').trim();
    if (!bankAccountId) {
      throw createHttpError('Destination bank account is required.', 400);
    }

    const transferDate = toSqlDate(data?.transferDate) || todaySql();
    const transactionReference = String(data?.transactionReference || '').trim().slice(0, 128);
    const remarks = String(data?.remarks || '').trim();
    const rawVerifiedPartyType = String(data?.verifiedPartyType || 'OTHER').trim().toUpperCase();
    const verifiedPartyType = ['CUSTOMER', 'CREDITOR', 'VENDOR', 'OTHER'].includes(rawVerifiedPartyType)
      ? rawVerifiedPartyType
      : 'OTHER';
    const verifiedPartyId = String(data?.verifiedPartyId || '').trim().slice(0, 64);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await this.assertNotLockedDate(conn, transferDate);

      const [entryRows]: any = await conn.query(
        'SELECT * FROM `solar_acc_suspense_entries` WHERE `id` = ? FOR UPDATE',
        [suspenseId]
      );
      const entry = entryRows?.[0];
      if (!entry) {
        throw createHttpError('Suspense entry not found.', 404);
      }

      const remainingBefore = round2(Number(entry.remaining_amount || 0));
      if (String(entry.status || '').toUpperCase() === 'RESOLVED' || remainingBefore <= 0.005) {
        throw createHttpError('This suspense entry has already been fully resolved.', 400);
      }

      if (requestedAmount > remainingBefore + 0.005) {
        throw createHttpError(
          `Transfer amount (₹${requestedAmount.toFixed(2)}) exceeds remaining unallocated suspense balance (₹${remainingBefore.toFixed(2)}).`,
          400
        );
      }

      const transferAmount = Math.abs(requestedAmount - remainingBefore) <= 0.01 ? remainingBefore : requestedAmount;
      const settings = await this.getSettingsRow(conn);
      const resolvedControl = await this.resolveSuspenseControlAccountsTx(conn, settings);
      const suspenseAccountId = entry.suspense_account_id || resolvedControl.suspenseAccountId;
      const clearingAccountId = entry.clearing_account_id || resolvedControl.clearingAccountId;

      const { bank, coaId: bankCoaId } = await this.resolveBankAccountTx(conn, bankAccountId, settings);

      // Default verified counterparty credit to Customer Advance / Unapplied Party Deposits (Balance Sheet Liability)
      // and strictly block REVENUE / EXPENSE / SUSPENSE accounts so artificial income/expense is never created.
      const settlementAccountId = String(data?.settlementAccountId || 'acc-2300').trim() || 'acc-2300';
      const [settRows]: any = await conn.query(
        'SELECT `id`, `code`, `name`, `account_type`, `sub_type`, `is_active` FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1',
        [settlementAccountId]
      );
      const settAcc = settRows?.[0];
      if (!settAcc || settAcc.is_active === 0) {
        throw createHttpError('Selected verified settlement ledger account was not found or is inactive.', 400);
      }
      if (settAcc.id === suspenseAccountId || settAcc.id === clearingAccountId) {
        throw createHttpError('Verified settlement account cannot be Suspense Account or Unidentified Clearing.', 400);
      }
      const settTypeUpper = String(settAcc.account_type || '').toUpperCase();
      if (settTypeUpper === 'REVENUE' || settTypeUpper === 'EXPENSE') {
        throw createHttpError('Unidentified suspense receipts cannot be booked directly to Revenue or Expense accounts.', 400);
      }
      const [moRows]: any = await conn.query(
        "SELECT `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? LIMIT 1",
        [settTypeUpper]
      );
      if (moRows?.[0]?.metadata_json) {
        try {
          const meta = JSON.parse(moRows[0].metadata_json);
          const bg = String(meta?.baseGroup || '').toUpperCase();
          if (bg === 'REVENUE' || bg === 'EXPENSE') {
            throw createHttpError('Unidentified suspense receipts cannot be booked directly to Revenue or Expense accounts.', 400);
          }
        } catch (parseErr: any) {
          if (parseErr?.statusCode) throw parseErr;
        }
      }

      const transferId = `strf-${Date.now()}-${randHex(3)}`;
      const transferNumber = `STRF-${transferDate.slice(0, 4)}-${randDigits(4)}`;
      const originalReference = String(entry.payment_reference || entry.suspense_number || '').trim();
      const effectiveRef = transactionReference || originalReference || transferNumber;
      const partyTagType = ['CUSTOMER', 'CREDITOR', 'VENDOR'].includes(verifiedPartyType) ? verifiedPartyType : 'NONE';

      const narration = `Suspense Transfer ${transferNumber} (${entry.suspense_number} → ${bank.account_name}) · Verified: ${verifiedPartyName}${effectiveRef ? ` · Ref: ${effectiveRef}` : ''}`;

      const journalEntryId = await this.insertAndPostJournalTx(
        conn,
        {
          entryDate: transferDate,
          referenceType: 'SUSPENSE_TRANSFER',
          referenceId: transferId,
          referenceNumber: effectiveRef,
          narration,
          status: 'POSTED',
          lines: [
            {
              accountId: bankCoaId,
              description: `Verified suspense deposit from ${verifiedPartyName} (Orig Ref: ${originalReference || entry.suspense_number})`,
              partyType: partyTagType,
              partyId: verifiedPartyId,
              partyName: verifiedPartyName,
              bankAccountId: bank.id,
              debit: transferAmount,
              credit: 0
            },
            {
              accountId: clearingAccountId,
              description: `Release unidentified clearing for ${entry.suspense_number}`,
              partyType: partyTagType,
              partyId: verifiedPartyId,
              partyName: verifiedPartyName,
              debit: 0,
              credit: transferAmount
            },
            {
              accountId: suspenseAccountId,
              description: `Debit Suspense Account (${entry.suspense_number} verified as ${verifiedPartyName})`,
              partyType: partyTagType,
              partyId: verifiedPartyId,
              partyName: verifiedPartyName,
              debit: transferAmount,
              credit: 0
            },
            {
              accountId: settAcc.id,
              description: `Verified counterparty credit: ${verifiedPartyName}${remarks ? ` (${remarks})` : ''}`,
              partyType: partyTagType,
              partyId: verifiedPartyId,
              partyName: verifiedPartyName,
              debit: 0,
              credit: transferAmount
            }
          ]
        },
        actor
      );

      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?',
        [transferAmount, bank.id]
      );

      const actorName = String(actor?.name || actor?.email || 'Admin');
      await conn.query(
        `INSERT INTO \`solar_acc_suspense_transfers\`
         (\`id\`, \`suspense_id\`, \`transfer_number\`, \`transfer_date\`, \`amount\`, \`bank_account_id\`, \`bank_account_name\`, \`verified_party_type\`, \`verified_party_id\`, \`verified_party_name\`, \`settlement_account_id\`, \`transaction_reference\`, \`original_reference\`, \`remarks\`, \`journal_entry_id\`, \`verified_by\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          transferId,
          entry.id,
          transferNumber,
          transferDate,
          transferAmount,
          bank.id,
          bank.account_name,
          verifiedPartyType,
          verifiedPartyId,
          verifiedPartyName,
          settAcc.id,
          effectiveRef,
          originalReference,
          remarks,
          journalEntryId,
          actorName
        ]
      );

      const newTransferred = round2(Number(entry.transferred_amount || 0) + transferAmount);
      const newRemaining = round2(Math.max(0, Number(entry.amount || 0) - newTransferred));
      const newStatus = newRemaining <= 0.01 ? 'RESOLVED' : 'PARTIALLY_RESOLVED';
      const resolvedAt = newStatus === 'RESOLVED' ? new Date().toISOString() : null;

      await conn.query(
        `UPDATE \`solar_acc_suspense_entries\`
         SET \`transferred_amount\` = ?, \`remaining_amount\` = ?, \`status\` = ?, \`resolved_at\` = ?
         WHERE \`id\` = ?`,
        [newTransferred, newRemaining <= 0.01 ? 0 : newRemaining, newStatus, resolvedAt, entry.id]
      );

      await this.logAudit(
        conn,
        actor,
        'SUSPENSE',
        'VERIFY_TRANSFER_SUSPENSE',
        entry.id,
        transferNumber,
        `Verified & transferred ₹${transferAmount.toFixed(2)} from ${entry.suspense_number} to ${bank.account_name} (Party: ${verifiedPartyName}, Remaining: ₹${(newRemaining <= 0.01 ? 0 : newRemaining).toFixed(2)}, Status: ${newStatus})`,
        {
          suspenseId: entry.id,
          suspenseNumber: entry.suspense_number,
          transferId,
          transferNumber,
          bankAccountId: bank.id,
          bankAccountName: bank.account_name,
          verifiedPartyType,
          verifiedPartyId,
          verifiedPartyName,
          settlementAccountId: settAcc.id,
          originalReference,
          transactionReference: effectiveRef,
          journalEntryId,
          transferredAmount: transferAmount,
          remainingAmount: newRemaining <= 0.01 ? 0 : newRemaining,
          status: newStatus
        }
      );

      await conn.commit();
      return {
        transferId,
        transferNumber,
        suspenseId: entry.id,
        suspenseNumber: entry.suspense_number,
        transferredAmount: transferAmount,
        remainingAmount: newRemaining <= 0.01 ? 0 : newRemaining,
        status: newStatus,
        bankAccountId: bank.id,
        bankAccountName: bank.account_name,
        journalEntryId
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ==========================================================
  // EMPLOYEE EXPENSE CLAIMS, ATTACHMENTS & PAYROLL INTEGRATION
  // ==========================================================
  public async postPayrollJournalTx(
    conn: mysql.PoolConnection,
    ps: any,
    settingsArg?: any,
    actor?: any,
    psColsArg?: Set<string> | null
  ): Promise<string> {
    if (!ps || !ps.id) return '';
    if (String(ps.journal_entry_id || '').trim() !== '') {
      return String(ps.journal_entry_id);
    }
    const [existingJes]: any = await conn.query(
      "SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'PAYROLL' AND `reference_id` = ? LIMIT 1",
      [ps.id]
    );
    if (existingJes?.[0]?.id) {
      const exId = String(existingJes[0].id);
      const cols = psColsArg || (await this.getTableColumnsTx(conn, 'solar_payslips'));
      if (cols?.has('journal_entry_id')) {
        await conn.query('UPDATE `solar_payslips` SET `journal_entry_id` = ? WHERE `id` = ?', [exId, ps.id]);
      }
      return exId;
    }

    const net = round2(Number(ps.net_salary ?? ps.netPay ?? 0));
    const tdsAmt = round2(Math.max(0, Number(ps.tds_amount ?? ps.tdsAmount ?? 0)));
    if (net <= 0 && tdsAmt <= 0) return '';

    const settings = settingsArg || (await this.getSettingsRow(conn));
    const entryDate = toSqlDate(ps.payment_date || ps.paymentDate || ps.created_at) || todaySql();
    await this.assertNotLockedDate(conn, entryDate);

    // Linked approved employee expense claims settled via this payslip
    const [linkedClaims]: any = await conn.query(
      'SELECT `id`, `expense_number`, `amount`, `tds_amount`, `net_payable`, `approval_journal_entry_id`, `expense_account_id`, `category` FROM `solar_expenses` WHERE `payslip_id` = ? FOR UPDATE',
      [ps.id]
    );

    let accruedClaimsTotal = 0;
    let unaccruedClaimsTotal = 0;
    for (const c of linkedClaims || []) {
      const claimNet = round2(
        c.net_payable !== undefined && c.net_payable !== null && Number(c.net_payable) > 0
          ? Number(c.net_payable)
          : Math.max(0, Number(c.amount || 0) - Number(c.tds_amount || 0))
      );
      if (claimNet <= 0) continue;
      if (String(c.approval_journal_entry_id || '').trim() !== '') {
        accruedClaimsTotal = round2(accruedClaimsTotal + claimNet);
      } else {
        unaccruedClaimsTotal = round2(unaccruedClaimsTotal + claimNet);
      }
    }

    // Fallback: if payslip stores embedded expenseReimbursements total even if rows weren't updated yet
    const embeddedClaimsTotal = round2(Number(ps.expense_reimbursement_total ?? ps.totalExpenseReimbursements ?? 0));
    if (accruedClaimsTotal === 0 && unaccruedClaimsTotal === 0 && embeddedClaimsTotal > 0) {
      unaccruedClaimsTotal = embeddedClaimsTotal;
    }

    const totalDebitsNeeded = round2(net + tdsAmt);
    const accruedPortion = round2(Math.min(totalDebitsNeeded, accruedClaimsTotal));
    const unaccruedPortion = round2(Math.min(Math.max(0, totalDebitsNeeded - accruedPortion), unaccruedClaimsTotal));
    const salaryPart = round2(Math.max(0, totalDebitsNeeded - accruedPortion - unaccruedPortion));

    const bankId = String(ps.bank_account_id ?? ps.bankAccountId ?? '').trim();
    let payCoa = '';
    let resolvedBankId = '';
    if (bankId) {
      const [bRows]: any = await conn.query('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1', [bankId]);
      const bank = bRows?.[0];
      if (bank) {
        resolvedBankId = bank.id;
        const isCashB = (await this.getRegisterBaseBehavior(conn, bank.account_type)) === 'CASH';
        payCoa = bank.coa_account_id || (isCashB ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020'));
      }
    }
    if (!payCoa) {
      const isCash = String(ps.payment_mode ?? ps.paymentMode ?? '').toLowerCase().includes('cash');
      payCoa = isCash ? (settings.default_cash_account_id || 'acc-1010') : (settings.default_bank_account_id || 'acc-1020');
    }

    const lines: any[] = [];
    if (salaryPart > 0) {
      lines.push({
        accountId: settings.default_payroll_account_id || 'acc-5030',
        description: `Salary & Allowances - ${ps.employee_name || ps.employeeName}`,
        partyType: 'EMPLOYEE',
        partyId: ps.employee_id || ps.employeeId || '',
        partyName: ps.employee_name || ps.employeeName || '',
        debit: salaryPart,
        credit: 0
      });
    }
    if (accruedPortion > 0) {
      lines.push({
        accountId: 'acc-2200',
        description: `Employee Expense Reimbursements Cleared (${(linkedClaims || []).length} claims)`,
        partyType: 'EMPLOYEE',
        partyId: ps.employee_id || ps.employeeId || '',
        partyName: ps.employee_name || ps.employeeName || '',
        debit: accruedPortion,
        credit: 0
      });
    }
    if (unaccruedPortion > 0) {
      lines.push({
        accountId: 'acc-5040',
        description: `Employee Expense Reimbursements - ${ps.employee_name || ps.employeeName}`,
        partyType: 'EMPLOYEE',
        partyId: ps.employee_id || ps.employeeId || '',
        partyName: ps.employee_name || ps.employeeName || '',
        debit: unaccruedPortion,
        credit: 0
      });
    }
    if (net > 0) {
      lines.push({
        accountId: payCoa,
        description: `Payroll Paid - ${ps.employee_name || ps.employeeName}`,
        partyType: 'EMPLOYEE',
        partyId: ps.employee_id || ps.employeeId || '',
        partyName: ps.employee_name || ps.employeeName || '',
        bankAccountId: resolvedBankId,
        debit: 0,
        credit: net
      });
    }
    if (tdsAmt > 0) {
      lines.push({
        accountId: settings.default_tds_account_id || 'acc-2150',
        description: `Payroll TDS Deducted - ${ps.employee_name || ps.employeeName}`,
        partyType: 'EMPLOYEE',
        partyId: ps.employee_id || ps.employeeId || '',
        partyName: ps.employee_name || ps.employeeName || '',
        debit: 0,
        credit: tdsAmt
      });
    }

    if (lines.length < 2) return '';

    const jeId = await this.insertAndPostJournalTx(
      conn,
      {
        entryDate,
        referenceType: 'PAYROLL',
        referenceId: ps.id,
        referenceNumber: `${ps.month}-${ps.year || ''}`.replace(/-$/, ''),
        narration: `Payroll disbursement for ${ps.employee_name || ps.employeeName} (${ps.month} ${ps.year || ''})${accruedPortion > 0 ? ` · Reimbursements ₹${accruedPortion.toFixed(2)}` : ''}`,
        status: 'POSTED',
        lines
      },
      actor || { id: 'system', name: 'Payroll System', role: 'Admin' }
    );

    if (resolvedBankId && net > 0) {
      await conn.query(
        'UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?',
        [net, resolvedBankId]
      );
    }

    const cols = psColsArg || (await this.getTableColumnsTx(conn, 'solar_payslips'));
    if (cols?.has('journal_entry_id')) {
      await conn.query('UPDATE `solar_payslips` SET `journal_entry_id` = ? WHERE `id` = ?', [jeId, ps.id]);
    }
    if ((linkedClaims || []).length > 0) {
      await conn.query(
        "UPDATE `solar_expenses` SET `status` = 'PAID', `settlement_method` = 'PAYROLL', `journal_entry_id` = ?, `paid_at` = COALESCE(NULLIF(`paid_at`, ''), ?), `paid_by` = COALESCE(NULLIF(`paid_by`, ''), ?) WHERE `payslip_id` = ?",
        [jeId, new Date().toISOString(), String(actor?.name || 'Payroll'), ps.id]
      );
    }
    return jeId;
  }

  public async linkAndFinalizePayslipExpensesTx(
    conn: mysql.PoolConnection,
    ps: {
      id: string;
      payslipNumber: string;
      employeeId: string;
      employeeName: string;
      month: string;
      year: number;
      status: string;
      paymentDate?: string | null;
      paymentMode?: string;
      bankAccountId?: string;
      netPay: number;
      tdsAmount: number;
      expenseReimbursements?: any[];
      expenseClaimIds?: string[];
    },
    actor: any
  ): Promise<{ expenseReimbursements: any[]; totalExpenseReimbursements: number; journalEntryId?: string }> {
    const requestedIdsRaw: string[] = Array.isArray(ps.expenseClaimIds)
      ? ps.expenseClaimIds.map(x => String(x || '').trim()).filter(Boolean)
      : (Array.isArray(ps.expenseReimbursements)
          ? ps.expenseReimbursements.map((x: any) => String(x?.claimId || x?.id || '').trim()).filter(Boolean)
          : []);
    const requestedIds = Array.from(new Set(requestedIdsRaw));
    const isPaid = String(ps.status || '').toUpperCase() === 'PAID';
    const nowIso = new Date().toISOString();
    const actorName = String(actor?.name || 'Payroll Admin');

    // Lock existing claims linked to this payslip
    const [currentlyLinkedRows]: any = await conn.query(
      'SELECT * FROM `solar_expenses` WHERE `payslip_id` = ? FOR UPDATE',
      [ps.id]
    );
    const requestedSet = new Set(requestedIds);
    for (const prev of currentlyLinkedRows || []) {
      if (!requestedSet.has(prev.id)) {
        if (String(prev.status || '').toUpperCase() === 'PAID' && isPaid) {
          throw createHttpError(`Cannot remove already-paid claim ${prev.expense_number} from a paid payslip.`, 400);
        }
        const prevHist = this.parseJsonArraySafe(prev.approval_history_json);
        prevHist.push(this.buildHistoryEntry('UNLINKED_PAYROLL', actor, `Removed from Payslip ${ps.payslipNumber}`));
        await conn.query(
          `UPDATE \`solar_expenses\`
           SET \`payslip_id\` = '', \`payslip_number\` = '', \`settlement_method\` = 'NONE', \`reimbursed_in_payroll_at\` = NULL, \`approval_history_json\` = ?
           WHERE \`id\` = ?`,
          [JSON.stringify(prevHist), prev.id]
        );
      }
    }

    const validatedItems: any[] = [];
    let totalReimbursement = 0;

    if (requestedIds.length > 0) {
      const ph = requestedIds.map(() => '?').join(',');
      const [claimRows]: any = await conn.query(
        `SELECT * FROM \`solar_expenses\` WHERE \`id\` IN (${ph}) FOR UPDATE`,
        requestedIds
      );
      const claimMap = new Map<string, any>();
      for (const r of claimRows || []) claimMap.set(String(r.id), r);

      const psEmpAliases = new Set<string>([String(ps.employeeId || '').trim()].filter(Boolean));
      if (ps.employeeId) {
        try {
          let empTbl = 'solar_employee';
          const [chk]: any = await conn.query("SHOW TABLES LIKE 'solar_employee'");
          if (!Array.isArray(chk) || chk.length === 0) empTbl = 'solar_employees';
          const [eRows]: any = await conn.query(
            `SELECT \`id\`, \`auth_uid\`, \`employee_code\` FROM \`${empTbl}\`
             WHERE \`id\` = ? OR \`auth_uid\` = ? OR (\`employee_code\` != '' AND \`employee_code\` = ?) LIMIT 1`,
            [ps.employeeId, ps.employeeId, ps.employeeId]
          );
          if (eRows?.[0]) {
            if (eRows[0].id) psEmpAliases.add(String(eRows[0].id).trim());
            if (eRows[0].auth_uid) psEmpAliases.add(String(eRows[0].auth_uid).trim());
            if (eRows[0].employee_code) psEmpAliases.add(String(eRows[0].employee_code).trim());
          }
        } catch {}
      }

      for (const cid of requestedIds) {
        const c = claimMap.get(cid);
        if (!c) {
          throw createHttpError(`Referenced expense claim (${cid}) was not found.`, 400);
        }
        const st = String(c.status || '').toUpperCase();
        const sm = String(c.settlement_method || 'NONE').toUpperCase();
        const existingPsId = String(c.payslip_id || '').trim();
        if (sm === 'SEPARATE_PAYMENT') {
          throw createHttpError(`Expense claim ${c.expense_number} has already been reimbursed separately.`, 400);
        }
        if (existingPsId !== '' && existingPsId !== ps.id) {
          throw createHttpError(`Expense claim ${c.expense_number} is already included in Payslip ${c.payslip_number || existingPsId}.`, 400);
        }
        if (st === 'PENDING_APPROVAL' || st === 'REJECTED' || st === 'DRAFT') {
          throw createHttpError(`Expense claim ${c.expense_number} (${st}) must be approved before payroll inclusion.`, 400);
        }
        if (st === 'PAID' && existingPsId !== ps.id) {
          throw createHttpError(`Expense claim ${c.expense_number} has already been paid.`, 400);
        }
        const claimEmpId = String(c.employee_id || '').trim();
        if (claimEmpId !== '' && psEmpAliases.size > 0 && !psEmpAliases.has(claimEmpId)) {
          throw createHttpError(`Expense claim ${c.expense_number} belongs to a different employee.`, 400);
        }

        const claimNet = round2(
          c.net_payable !== undefined && c.net_payable !== null && Number(c.net_payable) > 0
            ? Number(c.net_payable)
            : Math.max(0, Number(c.amount || 0) - Number(c.tds_amount || 0))
        );
        const atts = this.parseJsonArraySafe(c.attachments_json);
        totalReimbursement = round2(totalReimbursement + claimNet);
        validatedItems.push({
          claimId: c.id,
          expenseNumber: c.expense_number,
          expenseDate: toSqlDate(c.expense_date) || '',
          category: c.category || 'Expense',
          description: c.description || c.notes || c.category || 'Expense Reimbursement',
          amount: claimNet,
          attachmentCount: atts.length || (c.receipt_url ? 1 : 0),
          approvalJournalEntryId: c.approval_journal_entry_id || ''
        });

        const hist = this.parseJsonArraySafe(c.approval_history_json);
        if (existingPsId !== ps.id) {
          hist.push(
            this.buildHistoryEntry('LINKED_PAYROLL', actor, `Included in Payslip ${ps.payslipNumber} (${ps.month})`, {
              settlementMethod: 'PAYROLL'
            })
          );
        }
        if (isPaid && st !== 'PAID') {
          hist.push(
            this.buildHistoryEntry('PAID', actor, `Reimbursed via Payroll (${ps.payslipNumber})`, {
              settlementMethod: 'PAYROLL'
            })
          );
        }

        await conn.query(
          `UPDATE \`solar_expenses\`
           SET \`payslip_id\` = ?,
               \`payslip_number\` = ?,
               \`settlement_method\` = 'PAYROLL',
               \`reimbursed_in_payroll_at\` = COALESCE(\`reimbursed_in_payroll_at\`, ?),
               \`status\` = ?,
               \`payment_mode\` = ?,
               \`bank_account_id\` = COALESCE(NULLIF(?, ''), \`bank_account_id\`),
               \`paid_at\` = ?,
               \`paid_by\` = ?,
               \`approval_history_json\` = ?
           WHERE \`id\` = ?`,
          [
            ps.id,
            ps.payslipNumber,
            nowIso,
            isPaid ? 'PAID' : 'APPROVED',
            isPaid ? (ps.paymentMode || 'Payroll Transfer') : (c.payment_mode || 'Payroll Transfer'),
            isPaid ? String(ps.bankAccountId || '') : '',
            isPaid ? (c.paid_at || nowIso) : c.paid_at || null,
            isPaid ? (c.paid_by || actorName) : c.paid_by || '',
            JSON.stringify(hist),
            c.id
          ]
        );
      }
    }

    let journalEntryId: string | undefined;
    if (isPaid && String(ps.bankAccountId || '').trim() !== '') {
      const [psRows]: any = await conn.query('SELECT * FROM `solar_payslips` WHERE `id` = ? LIMIT 1 FOR UPDATE', [ps.id]);
      const psRow = psRows?.[0];
      if (psRow && !String(psRow.journal_entry_id || '').trim()) {
        const postedId = await this.postPayrollJournalTx(conn, { ...psRow, bank_account_id: ps.bankAccountId }, undefined, actor);
        if (postedId) journalEntryId = postedId;
      } else if (psRow?.journal_entry_id) {
        journalEntryId = String(psRow.journal_entry_id);
      }
    }

    return {
      expenseReimbursements: validatedItems,
      totalExpenseReimbursements: totalReimbursement,
      journalEntryId
    };
  }

  public async resolveEmployeeProfileForClaim(
    connOrPool: any,
    actor: any,
    requestedEmployeeId?: string
  ): Promise<{
    employeeId: string;
    authUid: string;
    employeeCode: string;
    employeeName: string;
    department: string;
    designation: string;
    email: string;
    aliasIds: string[];
  }> {
    const roleUpper = String(actor?.role || '').trim().toUpperCase();
    const isPrivileged = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper);
    const reqEmpId = String(requestedEmployeeId || '').trim();

    let empTbl = 'solar_employee';
    try {
      const [chk]: any = await connOrPool.query("SHOW TABLES LIKE 'solar_employee'");
      if (!Array.isArray(chk) || chk.length === 0) empTbl = 'solar_employees';
    } catch {}

    const actorId = String(actor?.id || '').trim();
    const actorEmpId = String(actor?.employeeId || '').trim();
    const actorEmail = String(actor?.email || '').trim().toLowerCase();

    if (reqEmpId && isPrivileged) {
      const [rows]: any = await connOrPool.query(
        `SELECT * FROM \`${empTbl}\` WHERE \`id\` = ? OR \`auth_uid\` = ? OR (\`employee_code\` != '' AND \`employee_code\` = ?) LIMIT 1`,
        [reqEmpId, reqEmpId, reqEmpId]
      );
      if (Array.isArray(rows) && rows.length > 0) {
        const e = rows[0];
        const employeeId = String(e.id || '').trim();
        const authUid = String(e.auth_uid || '').trim();
        const employeeCode = String(e.employee_code || e.id || '').trim();
        const aliasIds = Array.from(new Set([employeeId, authUid, employeeCode, reqEmpId].filter(Boolean)));
        return {
          employeeId,
          authUid,
          employeeCode,
          employeeName: e.name,
          department: e.department || 'Operations',
          designation: e.designation || '',
          email: e.email || '',
          aliasIds
        };
      }
      throw createHttpError('Selected employee record was not found.', 400);
    }

    if (reqEmpId && !isPrivileged) {
      const caller = await this.resolveEmployeeProfileForClaim(connOrPool, actor, undefined);
      if (!caller.aliasIds.includes(reqEmpId)) {
        throw createHttpError('Forbidden: You can only submit expense claims for your own account.', 403);
      }
      return caller;
    }

    const [empRows]: any = await connOrPool.query(
      `SELECT * FROM \`${empTbl}\` WHERE \`id\` = ? OR \`auth_uid\` = ? OR (\`employee_code\` != '' AND \`employee_code\` = ?) OR (\`email\` != '' AND LOWER(\`email\`) = ?) LIMIT 1`,
      [actorId, actorId, actorEmpId, actorEmail]
    );
    if (Array.isArray(empRows) && empRows.length > 0) {
      const e = empRows[0];
      const employeeId = String(e.id || '').trim();
      const authUid = String(e.auth_uid || actorId || '').trim();
      const employeeCode = String(e.employee_code || e.id || '').trim();
      const aliasIds = Array.from(new Set([employeeId, authUid, employeeCode, actorId, actorEmpId].filter(Boolean)));
      return {
        employeeId,
        authUid,
        employeeCode,
        employeeName: e.name,
        department: e.department || 'Operations',
        designation: e.designation || '',
        email: e.email || actorEmail || '',
        aliasIds
      };
    }

    const employeeId = actorEmpId || actorId;
    const employeeCode = actorEmpId || `EMP-${actorId.slice(-4).toUpperCase()}`;
    const aliasIds = Array.from(new Set([employeeId, employeeCode, actorId, actorEmpId].filter(Boolean)));
    return {
      employeeId,
      authUid: actorId,
      employeeCode,
      employeeName: String(actor?.name || actor?.email || 'Employee'),
      department: String(actor?.department || 'Operations'),
      designation: String(actor?.designation || actor?.role || ''),
      email: actorEmail,
      aliasIds
    };
  }

  private mapExpenseClaimRow(r: any, attachmentsMap: Map<string, any[]>) {
    const expDate = toSqlDate(r.expense_date) || '';
    const amount = round2(Number(r.amount || 0));
    const tdsPercentage = round2(Number(r.tds_percentage || 0));
    const tdsAmount = round2(Number(r.tds_amount || 0));
    const storedNet = r.net_payable !== null && r.net_payable !== undefined ? round2(Number(r.net_payable)) : null;
    const computedNet = round2(Math.max(0, amount - tdsAmount));
    const netPayable = storedNet === null || (storedNet === 0 && tdsAmount === 0 && amount > 0) ? computedNet : storedNet;
    const fromTable = attachmentsMap.get(r.id) || [];
    const fromJson = this.parseJsonArraySafe(r.attachments_json);
    const attachments = fromTable.length > 0 ? fromTable : fromJson;

    return {
      id: r.id,
      expenseNumber: r.expense_number,
      projectId: r.project_id || '',
      projectCode: r.project_code || '',
      vendorId: r.vendor_id || '',
      vendorName: r.vendor_name || r.employee_name || '',
      creditorId: r.creditor_id || '',
      creditorName: r.creditor_name || '',
      category: r.category || 'Travel & Food',
      amount,
      tdsPercentage,
      tdsAmount,
      netPayable,
      expenseDate: expDate,
      date: expDate,
      payrollMonth: r.payroll_month || (expDate ? expDate.slice(0, 7) : ''),
      paymentMode: r.payment_mode || 'Bank Transfer',
      referenceNo: r.reference_no || '',
      description: r.description || r.notes || '',
      notes: r.notes || '',
      receiptUrl: r.receipt_url || (attachments[0]?.fileUrl || ''),
      attachments,
      approvedBy: r.approved_by || '',
      expenseType: r.expense_type || 'REIMBURSEMENT',
      isEmployeeClaim: Boolean(Number(r.is_employee_claim || 0)) || String(r.expense_type || '').toUpperCase() === 'REIMBURSEMENT',
      status: r.status || 'PENDING_APPROVAL',
      employeeId: r.employee_id || '',
      employeeName: r.employee_name || '',
      gstAmount: Number(r.gst_amount || 0),
      itcEligible: Boolean(r.itc_eligible),
      bankAccountId: r.bank_account_id || '',
      expenseAccountId: r.expense_account_id || '',
      journalEntryId: r.journal_entry_id || '',
      approvalJournalEntryId: r.approval_journal_entry_id || '',
      submittedBy: r.submitted_by || r.employee_name || '',
      submittedAt: r.submitted_at || (r.created_at ? new Date(r.created_at).toISOString() : ''),
      reviewedBy: r.reviewed_by || r.approved_by || '',
      reviewedAt: r.reviewed_at || r.approved_at || '',
      approvedAt: r.approved_at || '',
      rejectionReason: r.rejection_reason || '',
      approvalHistory: this.parseJsonArraySafe(r.approval_history_json),
      settlementMethod: r.settlement_method || 'NONE',
      payslipId: r.payslip_id || '',
      payslipNumber: r.payslip_number || '',
      reimbursedInPayrollAt: r.reimbursed_in_payroll_at || '',
      paidAt: r.paid_at || '',
      paidBy: r.paid_by || '',
      tallySyncStatus: r.tally_sync_status || 'NOT SYNCED',
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined
    };
  }

  public async getEmployeeExpenseClaims(
    pool: mysql.Pool,
    actor: any,
    filters?: { scope?: string; status?: string; month?: string; employeeId?: string }
  ) {
    await this.ensureAccountingSchema(pool);
    const roleUpper = String(actor?.role || '').trim().toUpperCase();
    const canReview = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper);
    const myEmployee = await this.resolveEmployeeProfileForClaim(pool, actor);
    const myIdVariants = Array.from(new Set(myEmployee.aliasIds.filter(Boolean)));
    const requestedScope = String(filters?.scope || '').trim().toLowerCase();
    const restrictToSelf = !canReview || requestedScope === 'mine';
    const filterStatus = String(filters?.status || '').trim().toUpperCase();
    const filterMonth = String(filters?.month || '').trim();
    const filterEmployeeId = String(filters?.employeeId || '').trim();

    const whereParts: string[] = [];
    const params: any[] = [];

    if (restrictToSelf) {
      if (myIdVariants.length === 0) {
        whereParts.push('1 = 0');
      } else {
        const ph = myIdVariants.map(() => '?').join(',');
        whereParts.push(`\`employee_id\` IN (${ph})`);
        params.push(...myIdVariants);
      }
    } else {
      whereParts.push(`(\`is_employee_claim\` = 1 OR \`expense_type\` = 'REIMBURSEMENT' OR (\`employee_id\` IS NOT NULL AND \`employee_id\` != ''))`);
      if (filterEmployeeId && filterEmployeeId !== 'ALL') {
        const targetProfile = await this.resolveEmployeeProfileForClaim(pool, actor, filterEmployeeId).catch(() => null);
        const empAliases = targetProfile ? targetProfile.aliasIds : [filterEmployeeId];
        const ph = empAliases.map(() => '?').join(',');
        whereParts.push(`\`employee_id\` IN (${ph})`);
        params.push(...empAliases);
      }
    }

    if (filterStatus && filterStatus !== 'ALL') {
      whereParts.push('UPPER(`status`) = ?');
      params.push(filterStatus);
    }

    if (filterMonth && /^\d{4}-\d{2}$/.test(filterMonth)) {
      whereParts.push('(`payroll_month` = ? OR LEFT(`expense_date`, 7) = ?)');
      params.push(filterMonth, filterMonth);
    }

    const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const [resRows]: any = await pool.query(
      `SELECT * FROM \`solar_expenses\`
       ${whereClause}
       ORDER BY FIELD(\`status\`, 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PAID'), \`expense_date\` DESC, \`created_at\` DESC`,
      params
    );
    const rows: any[] = resRows || [];

    const attachmentsMap = new Map<string, any[]>();
    if (rows.length > 0) {
      const expIds = rows.map(r => r.id);
      const ph = expIds.map(() => '?').join(',');
      const [attRows]: any = await pool.query(
        `SELECT * FROM \`solar_expense_attachments\` WHERE \`expense_id\` IN (${ph}) ORDER BY \`uploaded_at\` ASC`,
        expIds
      );
      for (const a of attRows || []) {
        const arr = attachmentsMap.get(a.expense_id) || [];
        arr.push({
          id: a.id,
          expenseId: a.expense_id,
          fileName: a.file_name,
          fileUrl: a.file_url,
          mimeType: a.mime_type,
          fileSize: Number(a.file_size || 0),
          uploadedAt: a.uploaded_at || '',
          uploadedBy: a.uploaded_by || ''
        });
        attachmentsMap.set(a.expense_id, arr);
      }
    }

    const claims = rows.map(r => this.mapExpenseClaimRow(r, attachmentsMap));
    const ledgerByEmp = new Map<string, any>();
    const summary = {
      totalCount: claims.length,
      pendingCount: 0,
      pendingAmount: 0,
      approvedUnpaidCount: 0,
      approvedUnpaidAmount: 0,
      paidPayrollCount: 0,
      paidPayrollAmount: 0,
      paidSeparateCount: 0,
      paidSeparateAmount: 0,
      rejectedCount: 0,
      rejectedAmount: 0
    };

    for (const c of claims) {
      const st = String(c.status || '').toUpperCase();
      const sm = String(c.settlementMethod || 'NONE').toUpperCase();
      const val = round2(c.netPayable ?? c.amount ?? 0);
      const empKey = c.employeeId || c.employeeName || 'unknown';
      if (!ledgerByEmp.has(empKey)) {
        ledgerByEmp.set(empKey, {
          employeeId: c.employeeId || empKey,
          employeeName: c.employeeName || 'Employee',
          totalSubmitted: 0,
          pendingAmount: 0,
          approvedLiabilityAmount: 0,
          paidPayrollAmount: 0,
          paidSeparateAmount: 0,
          rejectedAmount: 0,
          claimCount: 0
        });
      }
      const empEntry = ledgerByEmp.get(empKey);
      empEntry.claimCount++;

      if (st === 'PENDING_APPROVAL') {
        summary.pendingCount++;
        summary.pendingAmount = round2(summary.pendingAmount + val);
        empEntry.pendingAmount = round2(empEntry.pendingAmount + val);
        empEntry.totalSubmitted = round2(empEntry.totalSubmitted + val);
      } else if (st === 'APPROVED') {
        summary.approvedUnpaidCount++;
        summary.approvedUnpaidAmount = round2(summary.approvedUnpaidAmount + val);
        empEntry.approvedLiabilityAmount = round2(empEntry.approvedLiabilityAmount + val);
        empEntry.totalSubmitted = round2(empEntry.totalSubmitted + val);
      } else if (st === 'PAID') {
        empEntry.totalSubmitted = round2(empEntry.totalSubmitted + val);
        if (sm === 'PAYROLL') {
          summary.paidPayrollCount++;
          summary.paidPayrollAmount = round2(summary.paidPayrollAmount + val);
          empEntry.paidPayrollAmount = round2(empEntry.paidPayrollAmount + val);
        } else {
          summary.paidSeparateCount++;
          summary.paidSeparateAmount = round2(summary.paidSeparateAmount + val);
          empEntry.paidSeparateAmount = round2(empEntry.paidSeparateAmount + val);
        }
      } else if (st === 'REJECTED') {
        summary.rejectedCount++;
        summary.rejectedAmount = round2(summary.rejectedAmount + val);
        empEntry.rejectedAmount = round2(empEntry.rejectedAmount + val);
      }
    }

    return {
      canReview,
      canPay: ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'].includes(roleUpper),
      myEmployee,
      claims,
      summary,
      employeeLedger: Array.from(ledgerByEmp.values()).sort((a, b) => b.approvedLiabilityAmount - a.approvedLiabilityAmount)
    };
  }

  public async saveEmployeeExpenseClaim(
    pool: mysql.Pool,
    data: any,
    actor: any,
    uploadedAttachmentRecords: Array<{
      id: string;
      fileName: string;
      fileUrl: string;
      filePath: string;
      mimeType: string;
      fileSize: number;
      uploadedAt: string;
      uploadedBy: string;
    }> = []
  ) {
    await this.ensureAccountingSchema(pool);
    const amount = round2(Number(data.amount || 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw createHttpError('Claim amount must be greater than zero.', 400);
    }

    const expDate = toSqlDate(data.expenseDate || data.date);
    if (!expDate) {
      throw createHttpError('Valid expense date (YYYY-MM-DD) is required.', 400);
    }
    const category = String(data.category || '').trim();
    if (!category) {
      throw createHttpError('Expense category is required.', 400);
    }
    const description = String(data.description || data.notes || '').trim();
    if (description.length < 3) {
      throw createHttpError('Please provide a clear description (minimum 3 characters).', 400);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const targetEmp = await this.resolveEmployeeProfileForClaim(conn, actor, data.employeeId);
      const id = String(data.id || '').trim() || `exp-${Date.now()}-${randHex(3)}`;

      const [exRows]: any = await conn.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE', [id]);
      const existing = exRows?.[0];
      const roleUpper = String(actor?.role || '').trim().toUpperCase();
      const isPrivileged = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper);

      if (existing) {
        const existingEmpId = String(existing.employee_id || '').trim();
        if (!isPrivileged && (!existingEmpId || !targetEmp.aliasIds.includes(existingEmpId))) {
          throw createHttpError('Forbidden: You can only edit your own expense claims.', 403);
        }
        const curStatus = String(existing.status || '').toUpperCase();
        if (curStatus === 'PAID' || String(existing.settlement_method || '').toUpperCase() === 'PAYROLL') {
          throw createHttpError('Paid or payroll-settled expense claims cannot be edited.', 400);
        }
        if (!isPrivileged && !['PENDING_APPROVAL', 'REJECTED', 'DRAFT'].includes(curStatus)) {
          throw createHttpError('Approved expense claims cannot be edited by employees.', 400);
        }
      } else {
        const refTrimmed = String(data.referenceNo || '').trim();
        if (refTrimmed) {
          const [dupRefRows]: any = await conn.query(
            `SELECT \`id\`, \`expense_number\` FROM \`solar_expenses\`
             WHERE \`employee_id\` = ? AND \`reference_no\` = ? AND \`amount\` = ? AND \`status\` != 'REJECTED'
             LIMIT 1 FOR UPDATE`,
            [targetEmp.employeeId, refTrimmed, amount]
          );
          if (dupRefRows?.length) {
            throw createHttpError(
              `Duplicate claim prevented: ${dupRefRows[0].expense_number} with reference "${refTrimmed}" and amount ₹${amount.toFixed(2)} is already submitted.`,
              409
            );
          }
        }
        const [dupRecentRows]: any = await conn.query(
          `SELECT \`id\`, \`expense_number\` FROM \`solar_expenses\`
           WHERE \`employee_id\` = ? AND \`expense_date\` = ? AND \`category\` = ? AND \`amount\` = ?
             AND COALESCE(\`description\`, \`notes\`, '') = ?
             AND \`created_at\` >= (NOW() - INTERVAL 15 SECOND)
           LIMIT 1 FOR UPDATE`,
          [targetEmp.employeeId, expDate, category, amount, description]
        );
        if (dupRecentRows?.length) {
          throw createHttpError(
            `Duplicate submission prevented: Claim ${dupRecentRows[0].expense_number} with identical details was just submitted.`,
            409
          );
        }
      }

      let projectId = String(data.projectId || '').trim();
      let projectCode = String(data.projectCode || '').trim();
      if (projectId) {
        const [pRows]: any = await conn.query('SELECT `id`, `project_code` FROM `solar_projects` WHERE `id` = ? LIMIT 1', [projectId]);
        if (pRows?.[0]) {
          projectCode = pRows[0].project_code || projectCode;
        }
      }

      const expNo = existing?.expense_number || String(data.expenseNumber || '').trim() || `CLM-${expDate.slice(0, 4)}-${randDigits(4)}`;
      const payrollMonth = expDate.slice(0, 7);
      const expAccId = this.resolveEmployeeExpenseCoaId(category, data.expenseAccountId || existing?.expense_account_id);
      const paymentMode = String(data.paymentMode || 'Self Paid (To Reimburse)').trim();
      const referenceNo = String(data.referenceNo || '').trim();
      const notes = String(data.notes || '').trim();
      const nowIso = new Date().toISOString();
      const actorName = String(actor?.name || actor?.email || targetEmp.employeeName).trim();

      // Merge existing attachments with any newly uploaded ones
      const [existingAttRows]: any = await conn.query(
        'SELECT * FROM `solar_expense_attachments` WHERE `expense_id` = ? ORDER BY `uploaded_at` ASC',
        [id]
      );
      const mergedAttachments: any[] = (existingAttRows || []).map((a: any) => ({
        id: a.id,
        expenseId: a.expense_id,
        fileName: a.file_name,
        fileUrl: a.file_url,
        mimeType: a.mime_type,
        fileSize: Number(a.file_size || 0),
        uploadedAt: a.uploaded_at || '',
        uploadedBy: a.uploaded_by || ''
      }));

      for (const up of uploadedAttachmentRecords) {
        await conn.query(
          `INSERT INTO \`solar_expense_attachments\`
           (\`id\`, \`expense_id\`, \`file_name\`, \`file_url\`, \`file_path\`, \`mime_type\`, \`file_size\`, \`uploaded_by\`, \`uploaded_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [up.id, id, up.fileName, up.fileUrl, up.filePath, up.mimeType, up.fileSize, up.uploadedBy, up.uploadedAt]
        );
        mergedAttachments.push({
          id: up.id,
          expenseId: id,
          fileName: up.fileName,
          fileUrl: up.fileUrl,
          mimeType: up.mimeType,
          fileSize: up.fileSize,
          uploadedAt: up.uploadedAt,
          uploadedBy: up.uploadedBy
        });
      }

      const history = existing ? this.parseJsonArraySafe(existing.approval_history_json) : [];
      history.push(
        this.buildHistoryEntry(
          existing ? (String(existing.status || '').toUpperCase() === 'REJECTED' ? 'RESUBMITTED' : 'UPDATED') : 'SUBMITTED',
          actor,
          notes || description
        )
      );

      // Resubmitting or editing always transitions back to PENDING_APPROVAL unless privileged explicitly keeps APPROVED without journal changes
      const nextStatus = 'PENDING_APPROVAL';
      if (existing?.approval_journal_entry_id) {
        // If an admin edited an approved claim before settlement, clean up stale accrual so re-approval posts updated amount
        await this.assertNotLockedDate(conn, toSqlDate(existing.expense_date) || expDate);
        await conn.query('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?', [existing.approval_journal_entry_id]);
        await conn.query('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?', [existing.approval_journal_entry_id]);
        await this.recalculateAccountBalances(conn);
      }

      const firstReceiptUrl = mergedAttachments[0]?.fileUrl || String(data.receiptUrl || existing?.receipt_url || '');

      await conn.query(
        `INSERT INTO \`solar_expenses\` (
           \`id\`, \`expense_number\`, \`project_id\`, \`project_code\`,
           \`vendor_id\`, \`vendor_name\`, \`creditor_id\`, \`creditor_name\`,
           \`category\`, \`amount\`, \`tds_percentage\`, \`tds_amount\`, \`net_payable\`,
           \`expense_date\`, \`payroll_month\`, \`payment_mode\`, \`reference_no\`,
           \`description\`, \`notes\`, \`receipt_url\`, \`attachments_json\`,
           \`expense_type\`, \`is_employee_claim\`, \`status\`,
           \`employee_id\`, \`employee_name\`,
           \`gst_amount\`, \`itc_eligible\`, \`bank_account_id\`, \`expense_account_id\`,
           \`journal_entry_id\`, \`approval_journal_entry_id\`,
           \`submitted_by\`, \`submitted_at\`, \`approved_by\`, \`approved_at\`,
           \`reviewed_by\`, \`reviewed_at\`, \`rejection_reason\`, \`approval_history_json\`,
           \`settlement_method\`, \`payslip_id\`, \`payslip_number\`, \`tally_sync_status\`
         ) VALUES (?, ?, ?, ?, '', ?, '', '', ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'REIMBURSEMENT', 1, ?, ?, ?, 0, 0, '', ?, '', '', ?, ?, '', NULL, '', NULL, '', ?, 'NONE', '', '', 'NOT SYNCED')
         ON DUPLICATE KEY UPDATE
           \`project_id\` = VALUES(\`project_id\`),
           \`project_code\` = VALUES(\`project_code\`),
           \`vendor_name\` = VALUES(\`vendor_name\`),
           \`category\` = VALUES(\`category\`),
           \`amount\` = VALUES(\`amount\`),
           \`net_payable\` = VALUES(\`net_payable\`),
           \`expense_date\` = VALUES(\`expense_date\`),
           \`payroll_month\` = VALUES(\`payroll_month\`),
           \`payment_mode\` = VALUES(\`payment_mode\`),
           \`reference_no\` = VALUES(\`reference_no\`),
           \`description\` = VALUES(\`description\`),
           \`notes\` = VALUES(\`notes\`),
           \`receipt_url\` = VALUES(\`receipt_url\`),
           \`attachments_json\` = VALUES(\`attachments_json\`),
           \`expense_type\` = 'REIMBURSEMENT',
           \`is_employee_claim\` = 1,
           \`status\` = VALUES(\`status\`),
           \`employee_id\` = VALUES(\`employee_id\`),
           \`employee_name\` = VALUES(\`employee_name\`),
           \`expense_account_id\` = VALUES(\`expense_account_id\`),
           \`approval_journal_entry_id\` = '',
           \`approved_by\` = '',
           \`approved_at\` = NULL,
           \`rejection_reason\` = '',
           \`approval_history_json\` = VALUES(\`approval_history_json\`)`,
        [
          id,
          expNo,
          projectId,
          projectCode,
          targetEmp.employeeName,
          category,
          amount,
          amount,
          expDate,
          payrollMonth,
          paymentMode,
          referenceNo,
          description,
          notes,
          firstReceiptUrl,
          JSON.stringify(mergedAttachments),
          nextStatus,
          targetEmp.employeeId,
          targetEmp.employeeName,
          expAccId,
          actorName,
          existing?.submitted_at || nowIso,
          JSON.stringify(history)
        ]
      );

      await this.logAudit(
        conn,
        actor,
        'EXPENSES',
        existing ? 'UPDATE_EXPENSE_CLAIM' : 'SUBMIT_EXPENSE_CLAIM',
        id,
        expNo,
        `${existing ? 'Resubmitted/updated' : 'Submitted'} employee expense claim ${expNo} by ${targetEmp.employeeName} for ₹${amount.toFixed(2)} (${category})`
      );
      await conn.commit();

      const [savedRows]: any = await pool.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1', [id]);
      const attMap = new Map<string, any[]>([[id, mergedAttachments]]);
      return this.mapExpenseClaimRow(savedRows[0], attMap);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  public async assertCanAccessExpenseClaim(pool: mysql.Pool, expenseId: string, actor: any, requireEdit = false): Promise<any> {
    await this.ensureAccountingSchema(pool);
    const [rows]: any = await pool.query('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1', [expenseId]);
    const exp = rows?.[0];
    if (!exp) {
      throw createHttpError('Expense claim not found.', 404);
    }
    const roleUpper = String(actor?.role || '').trim().toUpperCase();
    const isPrivileged = ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'].includes(roleUpper);
    if (isPrivileged) {
      if (requireEdit && (String(exp.status || '').toUpperCase() === 'PAID' || String(exp.settlement_method || '').toUpperCase() === 'PAYROLL')) {
        throw createHttpError('Settled or paid expense claims cannot be modified.', 400);
      }
      return exp;
    }

    const caller = await this.resolveEmployeeProfileForClaim(pool, actor);
    const expEmpId = String(exp.employee_id || '').trim();
    const ownerMatch = Boolean(expEmpId && caller.aliasIds.includes(expEmpId));
    if (!ownerMatch) {
      throw createHttpError('Forbidden: You do not have permission to access this expense claim.', 403);
    }
    if (requireEdit && !['PENDING_APPROVAL', 'REJECTED', 'DRAFT'].includes(String(exp.status || '').toUpperCase())) {
      throw createHttpError('Attachments on approved or paid claims cannot be modified.', 400);
    }
    return exp;
  }

  public async addAttachmentToExpenseClaim(
    pool: mysql.Pool,
    expenseId: string,
    attachment: {
      id: string;
      fileName: string;
      fileUrl: string;
      filePath: string;
      mimeType: string;
      fileSize: number;
      uploadedAt: string;
      uploadedBy: string;
    },
    actor: any
  ) {
    await this.assertCanAccessExpenseClaim(pool, expenseId, actor, true);
    await pool.query(
      `INSERT INTO \`solar_expense_attachments\`
       (\`id\`, \`expense_id\`, \`file_name\`, \`file_url\`, \`file_path\`, \`mime_type\`, \`file_size\`, \`uploaded_by\`, \`uploaded_at\`)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attachment.id,
        expenseId,
        attachment.fileName,
        attachment.fileUrl,
        attachment.filePath,
        attachment.mimeType,
        attachment.fileSize,
        attachment.uploadedBy,
        attachment.uploadedAt
      ]
    );
    const [attRows]: any = await pool.query(
      'SELECT * FROM `solar_expense_attachments` WHERE `expense_id` = ? ORDER BY `uploaded_at` ASC',
      [expenseId]
    );
    const mapped = (attRows || []).map((a: any) => ({
      id: a.id,
      expenseId: a.expense_id,
      fileName: a.file_name,
      fileUrl: a.file_url,
      mimeType: a.mime_type,
      fileSize: Number(a.file_size || 0),
      uploadedAt: a.uploaded_at || '',
      uploadedBy: a.uploaded_by || ''
    }));
    await pool.query(
      'UPDATE `solar_expenses` SET `attachments_json` = ?, `receipt_url` = COALESCE(NULLIF(`receipt_url`, ""), ?) WHERE `id` = ?',
      [JSON.stringify(mapped), mapped[0]?.fileUrl || '', expenseId]
    );
    return mapped;
  }

  public async removeAttachmentFromExpenseClaim(pool: mysql.Pool, expenseId: string, attId: string, actor: any) {
    await this.assertCanAccessExpenseClaim(pool, expenseId, actor, true);
    const [attRows]: any = await pool.query(
      'SELECT * FROM `solar_expense_attachments` WHERE `id` = ? AND `expense_id` = ? LIMIT 1',
      [attId, expenseId]
    );
    const removed = attRows?.[0] || null;
    await pool.query('DELETE FROM `solar_expense_attachments` WHERE `id` = ? AND `expense_id` = ?', [attId, expenseId]);
    const [remRows]: any = await pool.query(
      'SELECT * FROM `solar_expense_attachments` WHERE `expense_id` = ? ORDER BY `uploaded_at` ASC',
      [expenseId]
    );
    const mapped = (remRows || []).map((a: any) => ({
      id: a.id,
      expenseId: a.expense_id,
      fileName: a.file_name,
      fileUrl: a.file_url,
      mimeType: a.mime_type,
      fileSize: Number(a.file_size || 0),
      uploadedAt: a.uploaded_at || '',
      uploadedBy: a.uploaded_by || ''
    }));
    await pool.query(
      'UPDATE `solar_expenses` SET `attachments_json` = ?, `receipt_url` = ? WHERE `id` = ?',
      [JSON.stringify(mapped), mapped[0]?.fileUrl || '', expenseId]
    );
    return { removed, attachments: mapped };
  }
}

export const accountingService = new AccountingService();
