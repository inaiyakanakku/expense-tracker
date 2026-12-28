import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';

let dbInstance: SQLite.SQLiteDatabase | null = null;
let dbInitPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let webUnloadHookRegistered = false;

function isWebAccessHandleLockError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('createSyncAccessHandle') ||
    msg.includes('AccessHandlePoolVFS') ||
    msg.includes('Access Handles cannot be created')
  );
}

async function openWebDbWithRetry(allowMemoryFallback: boolean): Promise<SQLite.SQLiteDatabase> {
  const delays = [350, 500, 750];
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await SQLite.openDatabaseAsync('asset_expense_ledger.db');
    } catch (err) {
      lastError = err;
      if (!isWebAccessHandleLockError(err) || attempt === delays.length) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }

  if (allowMemoryFallback && isWebAccessHandleLockError(lastError)) {
    return SQLite.openDatabaseAsync(':memory:');
  }
  throw lastError;
}

function registerWebUnloadCleanup(): void {
  if (Platform.OS !== 'web' || webUnloadHookRegistered) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  webUnloadHookRegistered = true;

  const closeActiveDb = () => {
    const active = dbInstance;
    dbInstance = null;
    dbInitPromise = null;
    if (active) {
      void active.closeAsync().catch(() => {});
    }
  };
  window.addEventListener('pagehide', closeActiveDb);
  window.addEventListener('beforeunload', closeActiveDb);
}

export async function getDb(options?: {
  allowMemoryFallback?: boolean;
}): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    const db =
      Platform.OS === 'web'
        ? await openWebDbWithRetry(Boolean(options?.allowMemoryFallback))
        : await SQLite.openDatabaseAsync('asset_expense_ledger.db');
    await db.execAsync(
      Platform.OS === 'web'
        ? 'PRAGMA foreign_keys = ON;'
        : `
          PRAGMA journal_mode = WAL;
          PRAGMA foreign_keys = ON;
        `
    );

    await runMigrations(db);
    dbInstance = db;
    registerWebUnloadCleanup();
    return db;
  })();

  try {
    return await dbInitPromise;
  } catch (error) {
    dbInitPromise = null;
    throw error;
  }
}

async function runMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  const result = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
  let currentVersion = result?.user_version ?? 0;

  if (currentVersion < 1) {
    await db.execAsync(`
      BEGIN TRANSACTION;

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT,
        is_system INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        asset_type TEXT NOT NULL,
        brand TEXT,
        model TEXT,
        identifier_code TEXT,
        purchase_date TEXT,
        purchase_price_minor INTEGER NOT NULL DEFAULT 0,
        warranty_expires_on TEXT,
        current_odometer_km INTEGER,
        service_vendor_name TEXT,
        service_vendor_phone TEXT,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS maintenance_schedules (
        id TEXT PRIMARY KEY NOT NULL,
        asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        schedule_kind TEXT NOT NULL,
        interval_months INTEGER,
        interval_km INTEGER,
        fixed_due_date TEXT,
        lead_days INTEGER NOT NULL DEFAULT 15,
        last_completed_on TEXT,
        last_odometer_km INTEGER,
        next_due_date TEXT,
        next_due_km INTEGER,
        snoozed_until TEXT,
        notification_ids_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id TEXT PRIMARY KEY NOT NULL,
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
        schedule_id TEXT REFERENCES maintenance_schedules(id) ON DELETE SET NULL,
        amount_minor INTEGER NOT NULL,
        expense_date TEXT NOT NULL,
        expense_type TEXT NOT NULL DEFAULT 'general',
        payment_method TEXT,
        odometer_km INTEGER,
        merchant_name TEXT,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS expense_attachments (
        id TEXT PRIMARY KEY NOT NULL,
        expense_id TEXT REFERENCES expenses(id) ON DELETE CASCADE,
        asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE,
        local_uri TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_expenses_asset ON expenses(asset_id, expense_date DESC);
      CREATE INDEX IF NOT EXISTS idx_schedules_due ON maintenance_schedules(is_active, next_due_date);

      PRAGMA user_version = 1;
      COMMIT;
    `);
    currentVersion = 1;
  }

  if (currentVersion < 2) {
    const nowIso = new Date().toISOString();
    await db.execAsync(`
      BEGIN TRANSACTION;

      ALTER TABLE categories ADD COLUMN updated_at TEXT;
      ALTER TABLE assets ADD COLUMN updated_at TEXT;
      ALTER TABLE maintenance_schedules ADD COLUMN updated_at TEXT;
      ALTER TABLE expenses ADD COLUMN updated_at TEXT;

      UPDATE categories SET updated_at = '${nowIso}' WHERE updated_at IS NULL;
      UPDATE assets SET updated_at = COALESCE(created_at, '${nowIso}') WHERE updated_at IS NULL;
      UPDATE maintenance_schedules SET updated_at = '${nowIso}' WHERE updated_at IS NULL;
      UPDATE expenses SET updated_at = COALESCE(created_at, '${nowIso}') WHERE updated_at IS NULL;

      CREATE TABLE IF NOT EXISTS sync_outbox (
        id TEXT PRIMARY KEY NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      );

      CREATE TABLE IF NOT EXISTS sync_meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT
      );

      PRAGMA user_version = 2;
      COMMIT;
    `);
    currentVersion = 2;
  }

  if (currentVersion < 3) {
    const nowIso = new Date().toISOString();
    await db.execAsync(`
      BEGIN TRANSACTION;

      ALTER TABLE expenses ADD COLUMN fuel_liters_ml INTEGER;
      ALTER TABLE expenses ADD COLUMN household_id TEXT;
      ALTER TABLE assets ADD COLUMN household_id TEXT;
      ALTER TABLE expense_attachments ADD COLUMN remote_url TEXT;
      ALTER TABLE expense_attachments ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'local';
      ALTER TABLE expense_attachments ADD COLUMN updated_at TEXT;

      UPDATE expense_attachments SET updated_at = COALESCE(created_at, '${nowIso}') WHERE updated_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_expenses_fuel ON expenses(asset_id, expense_type, expense_date DESC);
      CREATE INDEX IF NOT EXISTS idx_assets_household ON assets(household_id);

      PRAGMA user_version = 3;
      COMMIT;
    `);
    currentVersion = 3;
  }

  if (currentVersion < 4) {
    await db.execAsync(`
      BEGIN TRANSACTION;

      CREATE TABLE IF NOT EXISTS recurring_bills (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        amount_minor INTEGER NOT NULL,
        interval_months INTEGER NOT NULL DEFAULT 1,
        next_due_date TEXT NOT NULL,
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recurring_due ON recurring_bills(is_active, next_due_date);

      PRAGMA user_version = 4;
      COMMIT;
    `);
    currentVersion = 4;
  }

  if (currentVersion < 5) {
    await db.execAsync(`
      BEGIN TRANSACTION;

      ALTER TABLE recurring_bills ADD COLUMN bill_kind TEXT NOT NULL DEFAULT 'fixed';
      ALTER TABLE recurring_bills ADD COLUMN total_installments INTEGER;
      ALTER TABLE recurring_bills ADD COLUMN paid_installments INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE recurring_bills ADD COLUMN notes TEXT;

      CREATE TABLE IF NOT EXISTS income_entries (
        id TEXT PRIMARY KEY NOT NULL,
        source_name TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'salary',
        amount_minor INTEGER NOT NULL,
        received_date TEXT NOT NULL,
        linked_receivable_id TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS receivables (
        id TEXT PRIMARY KEY NOT NULL,
        person_name TEXT NOT NULL,
        title TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'loan',
        principal_minor INTEGER NOT NULL,
        collected_minor INTEGER NOT NULL DEFAULT 0,
        monthly_emi_minor INTEGER,
        total_months INTEGER,
        paid_months INTEGER NOT NULL DEFAULT 0,
        next_due_date TEXT,
        is_settled INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS receivable_payments (
        id TEXT PRIMARY KEY NOT NULL,
        receivable_id TEXT NOT NULL REFERENCES receivables(id) ON DELETE CASCADE,
        amount_minor INTEGER NOT NULL,
        paid_date TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_income_date ON income_entries(received_date DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_receivables_open ON receivables(is_settled, next_due_date);
      CREATE INDEX IF NOT EXISTS idx_receivable_payments_ref ON receivable_payments(receivable_id, paid_date DESC);

      PRAGMA user_version = 5;
      COMMIT;
    `);
    currentVersion = 5;
  }

  if (currentVersion < 6) {
    await db.execAsync(`
      BEGIN TRANSACTION;

      CREATE TABLE IF NOT EXISTS split_groups (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT,
        default_currency TEXT NOT NULL DEFAULT 'INR',
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS split_group_members (
        id TEXT PRIMARY KEY NOT NULL,
        group_id TEXT NOT NULL REFERENCES split_groups(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        phone TEXT,
        app_uid TEXT,
        is_app_user INTEGER NOT NULL DEFAULT 0,
        invite_status TEXT NOT NULL DEFAULT 'not_invited',
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS expense_splits (
        id TEXT PRIMARY KEY NOT NULL,
        expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
        group_id TEXT REFERENCES split_groups(id) ON DELETE SET NULL,
        payer_uid TEXT,
        title TEXT NOT NULL,
        total_amount_minor INTEGER NOT NULL,
        split_method TEXT NOT NULL DEFAULT 'equal',
        participant_count INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS split_participants (
        id TEXT PRIMARY KEY NOT NULL,
        split_id TEXT NOT NULL REFERENCES expense_splits(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        phone TEXT,
        app_uid TEXT,
        is_app_user INTEGER NOT NULL DEFAULT 0,
        invite_status TEXT NOT NULL DEFAULT 'not_invited',
        share_minor INTEGER NOT NULL,
        paid_minor INTEGER NOT NULL DEFAULT 0,
        settlement_status TEXT NOT NULL DEFAULT 'unpaid',
        payment_method TEXT,
        paid_on TEXT,
        linked_income_id TEXT REFERENCES income_entries(id) ON DELETE SET NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_split_group_members_group ON split_group_members(group_id, is_active, sort_order);
      CREATE INDEX IF NOT EXISTS idx_split_participants_split ON split_participants(split_id);
      CREATE INDEX IF NOT EXISTS idx_split_participants_status ON split_participants(settlement_status);

      PRAGMA user_version = 6;
      COMMIT;
    `);
  }
}
