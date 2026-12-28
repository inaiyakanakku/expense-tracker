import { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/client';
import {
  createExpenseWithAssetSync,
  deleteExpenseWithScheduleRecalc,
  updateExpenseWithScheduleRecalc,
} from '../db/repositories/expenseRepo';
import {
  getDueSoonSchedules,
  markScheduleServiced,
  snoozeScheduleByDays,
  updateAssetDetails,
} from '../db/repositories/assetRepo';
import { createAssetFromTemplate, seedDefaultCategories } from '../db/seed';
import { getLocalDatePlusDays } from '../utils/dates';

jest.mock('../db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('../services/attachments', () => ({
  deleteLocalReceiptFile: jest.fn(),
}));

function createInMemorySqliteAdapter() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      icon TEXT,
      is_system INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT
    );
    CREATE TABLE assets (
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
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE maintenance_schedules (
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
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );
    CREATE TABLE expenses (
      id TEXT PRIMARY KEY NOT NULL,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
      schedule_id TEXT REFERENCES maintenance_schedules(id) ON DELETE SET NULL,
      amount_minor INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      expense_type TEXT NOT NULL DEFAULT 'general',
      payment_method TEXT,
      odometer_km INTEGER,
      fuel_liters_ml INTEGER,
      household_id TEXT,
      merchant_name TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE expense_attachments (
      id TEXT PRIMARY KEY NOT NULL,
      expense_id TEXT REFERENCES expenses(id) ON DELETE CASCADE,
      asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE,
      local_uri TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE sync_outbox (
      id TEXT PRIMARY KEY NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT
    );
    CREATE TABLE sync_meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );
    CREATE TABLE income_entries (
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
    CREATE TABLE split_groups (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      icon TEXT,
      default_currency TEXT NOT NULL DEFAULT 'INR',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE split_group_members (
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
    CREATE TABLE expense_splits (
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
    CREATE TABLE split_participants (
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
  `);

  return {
    raw,
    async execAsync(sql: string) {
      raw.exec(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      raw.prepare(sql).run(...(params as any[]));
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const row = raw.prepare(sql).get(...(params as any[]));
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as any[])) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

describe('expenseRepo & assetRepo SQLite integration', () => {
  let adapter: ReturnType<typeof createInMemorySqliteAdapter>;

  beforeEach(async () => {
    adapter = createInMemorySqliteAdapter();
    (getDb as jest.Mock).mockResolvedValue(adapter);
    await seedDefaultCategories();

    await adapter.runAsync(
      `INSERT INTO assets (
        id, name, asset_type, purchase_date, purchase_price_minor,
        current_odometer_km, is_archived, created_at
      ) VALUES ('a1', 'Activa 6G', 'vehicle_2w', '2025-01-15', 8500000, 10000, 0, '2025-01-15T00:00:00Z')`
    );

    await adapter.runAsync(
      `INSERT INTO maintenance_schedules (
        id, asset_id, title, schedule_kind, interval_months, interval_km,
        lead_days, last_completed_on, last_odometer_km, next_due_date, next_due_km, is_active
      ) VALUES ('s1', 'a1', 'Engine Oil', 'recurring_time', 4, 3000, 10, '2026-01-31', 10000, '2026-05-31', 13000, 1)`
    );
  });

  afterEach(() => {
    adapter.raw.close();
  });

  it('rejects invalid minor units and invalid calendar dates at repository boundary', async () => {
    await expect(
      createExpenseWithAssetSync({
        id: 'e-bad-amt',
        categoryId: 'cat_groceries',
        assetId: null,
        scheduleId: null,
        amountMinor: 120.5,
        expenseDate: '2026-06-01',
        expenseType: 'general',
      })
    ).rejects.toThrow('amountMinor');

    await expect(
      createExpenseWithAssetSync({
        id: 'e-bad-date',
        categoryId: 'cat_groceries',
        assetId: null,
        scheduleId: null,
        amountMinor: 5000,
        expenseDate: '2026-02-30',
        expenseType: 'general',
      })
    ).rejects.toThrow('expenseDate');
  });

  it('guards against backdated logs and supports edit & delete schedule rollback', async () => {
    // Newer service on 2026-05-31 -> advances schedule to 2026-09-30 (12,500 + 3,000 = 15,500 km)
    await createExpenseWithAssetSync({
      id: 'e-new',
      categoryId: 'cat_service_repairs',
      assetId: 'a1',
      scheduleId: 's1',
      amountMinor: 125000,
      expenseDate: '2026-05-31',
      expenseType: 'routine_service',
      odometerKm: 12500,
    });

    let sched = await adapter.getFirstAsync<any>(
      `SELECT last_completed_on, next_due_date, next_due_km FROM maintenance_schedules WHERE id = 's1'`
    );
    expect(sched.last_completed_on).toBe('2026-05-31');
    expect(sched.next_due_date).toBe('2026-09-30');
    expect(sched.next_due_km).toBe(15500);

    // Backdated historical entry on 2026-03-15 -> must NOT overwrite 2026-05-31
    await createExpenseWithAssetSync({
      id: 'e-old',
      categoryId: 'cat_service_repairs',
      assetId: 'a1',
      scheduleId: 's1',
      amountMinor: 90000,
      expenseDate: '2026-03-15',
      expenseType: 'routine_service',
      odometerKm: 11200,
    });

    sched = await adapter.getFirstAsync<any>(
      `SELECT last_completed_on, next_due_date FROM maintenance_schedules WHERE id = 's1'`
    );
    expect(sched.last_completed_on).toBe('2026-05-31');
    expect(sched.next_due_date).toBe('2026-09-30');

    // Delete newer expense -> rolls back to 2026-03-15 (next_due_date = 2026-07-15)
    await deleteExpenseWithScheduleRecalc('e-new');
    sched = await adapter.getFirstAsync<any>(
      `SELECT last_completed_on, next_due_date, next_due_km FROM maintenance_schedules WHERE id = 's1'`
    );
    expect(sched.last_completed_on).toBe('2026-03-15');
    expect(sched.next_due_date).toBe('2026-07-15');
    expect(sched.next_due_km).toBe(14200);

    // Delete remaining expense -> falls back to assets.purchase_date (2025-01-15 -> 2025-05-15)
    await deleteExpenseWithScheduleRecalc('e-old');
    sched = await adapter.getFirstAsync<any>(
      `SELECT last_completed_on, next_due_date FROM maintenance_schedules WHERE id = 's1'`
    );
    expect(sched.last_completed_on).toBe('2025-01-15');
    expect(sched.next_due_date).toBe('2025-05-15');
  });

  it('recalculates schedules on expense edit and updates odometer only when confirmed', async () => {
    await createExpenseWithAssetSync({
      id: 'e1',
      categoryId: 'cat_service_repairs',
      assetId: 'a1',
      scheduleId: 's1',
      amountMinor: 100000,
      expenseDate: '2026-04-30',
      expenseType: 'routine_service',
      odometerKm: 12000,
    });

    // Unconfirmed lower odometer preserves 12000 via MAX
    await createExpenseWithAssetSync({
      id: 'e2',
      categoryId: 'cat_fuel',
      assetId: 'a1',
      scheduleId: null,
      amountMinor: 50000,
      expenseDate: '2026-05-01',
      expenseType: 'fuel',
      odometerKm: 11500,
    });
    let asset = await adapter.getFirstAsync<any>(
      `SELECT current_odometer_km FROM assets WHERE id = 'a1'`
    );
    expect(asset.current_odometer_km).toBe(12000);

    // Confirmed lower odometer updates asset reading
    await updateExpenseWithScheduleRecalc({
      id: 'e2',
      categoryId: 'cat_fuel',
      assetId: 'a1',
      scheduleId: null,
      amountMinor: 50000,
      expenseDate: '2026-05-01',
      expenseType: 'fuel',
      odometerKm: 11500,
      allowLowerOdometer: true,
    });
    asset = await adapter.getFirstAsync<any>(
      `SELECT current_odometer_km FROM assets WHERE id = 'a1'`
    );
    expect(asset.current_odometer_km).toBe(11500);
  });

  it('excludes actively snoozed schedules from getDueSoonSchedules', async () => {
    const dueBeforeSnooze = await getDueSoonSchedules('2026-12-31', 500, '2026-06-01');
    expect(dueBeforeSnooze).toHaveLength(1);

    const snoozeUntil = await snoozeScheduleByDays('s1', 7);
    const dueWhileSnoozed = await getDueSoonSchedules('2099-12-31', 500, getLocalDatePlusDays(0));
    expect(dueWhileSnoozed).toHaveLength(0);

    const dueWhenSnoozeExpires = await getDueSoonSchedules('2099-12-31', 500, snoozeUntil);
    expect(dueWhenSnoozeExpires).toHaveLength(1);
  });

  it('enqueues upsert and delete mutations into sync_outbox inside the transaction', async () => {
    await createExpenseWithAssetSync({
      id: 'e-sync-1',
      categoryId: 'cat_groceries',
      assetId: null,
      scheduleId: null,
      amountMinor: 25000,
      expenseDate: '2026-06-05',
      expenseType: 'general',
    });

    let outboxRow = await adapter.getFirstAsync<any>(
      `SELECT operation, entity_type, entity_id FROM sync_outbox WHERE id = 'expenses:e-sync-1'`
    );
    expect(outboxRow).toEqual({
      operation: 'upsert',
      entity_type: 'expenses',
      entity_id: 'e-sync-1',
    });

    await deleteExpenseWithScheduleRecalc('e-sync-1');
    outboxRow = await adapter.getFirstAsync<any>(
      `SELECT operation FROM sync_outbox WHERE id = 'expenses:e-sync-1'`
    );
    expect(outboxRow.operation).toBe('delete');
  });

  it('automatically syncs Warranty Expiry schedule on asset create, update, and clear', async () => {
    const assetId = await createAssetFromTemplate({
      assetType: 'split_ac',
      customName: 'Bedroom AC',
      purchaseDate: '2026-06-01',
      purchasePriceMinor: 4200000,
      warrantyExpiresOn: '2028-06-01',
    });

    let warrantySched = await adapter.getFirstAsync<any>(
      `SELECT id, schedule_kind, fixed_due_date, next_due_date, lead_days, is_active
       FROM maintenance_schedules
       WHERE asset_id = ? AND title = 'Warranty Expiry'`,
      [assetId]
    );
    expect(warrantySched).toEqual(
      expect.objectContaining({
        schedule_kind: 'fixed_date',
        fixed_due_date: '2028-06-01',
        next_due_date: '2028-06-01',
        lead_days: 30,
        is_active: 1,
      })
    );

    const warrantyId = warrantySched.id;

    await updateAssetDetails({
      id: assetId,
      name: 'Bedroom AC',
      purchasePriceMinor: 4200000,
      warrantyExpiresOn: '2029-06-01',
    });
    warrantySched = await adapter.getFirstAsync<any>(
      `SELECT fixed_due_date, next_due_date, is_active FROM maintenance_schedules WHERE id = ?`,
      [warrantyId]
    );
    expect(warrantySched).toEqual({
      fixed_due_date: '2029-06-01',
      next_due_date: '2029-06-01',
      is_active: 1,
    });

    await updateAssetDetails({
      id: assetId,
      name: 'Bedroom AC',
      purchasePriceMinor: 4200000,
      warrantyExpiresOn: null,
    });
    warrantySched = await adapter.getFirstAsync<any>(
      `SELECT is_active FROM maintenance_schedules WHERE id = ?`,
      [warrantyId]
    );
    expect(warrantySched.is_active).toBe(0);
  });

  it('marks schedule serviced at zero cost, advancing due dates and clearing snooze', async () => {
    await snoozeScheduleByDays('s1', 7);
    await markScheduleServiced('s1', '2026-07-15', 14800);

    const sched = await adapter.getFirstAsync<any>(
      `SELECT last_completed_on, next_due_date, next_due_km, snoozed_until
       FROM maintenance_schedules WHERE id = 's1'`
    );
    expect(sched).toEqual({
      last_completed_on: '2026-07-15',
      next_due_date: '2026-11-15',
      next_due_km: 17800,
      snoozed_until: null,
    });

    const asset = await adapter.getFirstAsync<any>(
      `SELECT current_odometer_km FROM assets WHERE id = 'a1'`
    );
    expect(asset.current_odometer_km).toBe(14800);
  });
});
