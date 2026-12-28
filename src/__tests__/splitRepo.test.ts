import { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/client';
import {
  createExpenseWithAssetSync,
  deleteExpenseWithScheduleRecalc,
  updateExpenseWithScheduleRecalc,
} from '../db/repositories/expenseRepo';
import {
  createSplitGroup,
  getSplitGroupMembers,
  linkGroupMemberToAppUser,
  removeGroupMember,
} from '../db/repositories/splitGroupRepo';
import {
  createSplitForExpense,
  getSplitDetail,
  markParticipantPaid,
  undoParticipantPaid,
} from '../db/repositories/splitRepo';

jest.mock('../db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('../services/syncService', () => ({
  scheduleBackgroundSync: jest.fn(),
}));

jest.mock('../services/attachments', () => ({
  deleteLocalReceiptFile: jest.fn(),
}));

jest.mock('expo-crypto', () => {
  let seq = 1;
  return {
    randomUUID: () => `split-uuid-${seq++}`,
  };
});

function createSplitTestDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE categories (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT, is_system INTEGER NOT NULL DEFAULT 0, updated_at TEXT);
    CREATE TABLE assets (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, asset_type TEXT NOT NULL, brand TEXT, model TEXT, identifier_code TEXT, purchase_date TEXT, purchase_price_minor INTEGER NOT NULL DEFAULT 0, warranty_expires_on TEXT, current_odometer_km INTEGER, service_vendor_name TEXT, service_vendor_phone TEXT, household_id TEXT, is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE maintenance_schedules (id TEXT PRIMARY KEY NOT NULL, asset_id TEXT NOT NULL, title TEXT NOT NULL, schedule_kind TEXT NOT NULL, interval_months INTEGER, interval_km INTEGER, fixed_due_date TEXT, lead_days INTEGER NOT NULL DEFAULT 15, last_completed_on TEXT, last_odometer_km INTEGER, next_due_date TEXT, next_due_km INTEGER, snoozed_until TEXT, notification_ids_json TEXT NOT NULL DEFAULT '[]', is_active INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
    CREATE TABLE expenses (id TEXT PRIMARY KEY NOT NULL, category_id TEXT, asset_id TEXT, schedule_id TEXT, amount_minor INTEGER NOT NULL, expense_date TEXT NOT NULL, expense_type TEXT NOT NULL DEFAULT 'general', payment_method TEXT, odometer_km INTEGER, fuel_liters_ml INTEGER, household_id TEXT, merchant_name TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE expense_attachments (id TEXT PRIMARY KEY NOT NULL, expense_id TEXT, asset_id TEXT, local_uri TEXT NOT NULL, mime_type TEXT NOT NULL, remote_url TEXT, sync_status TEXT NOT NULL DEFAULT 'local', created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE income_entries (id TEXT PRIMARY KEY NOT NULL, source_name TEXT NOT NULL, source_type TEXT NOT NULL DEFAULT 'salary', amount_minor INTEGER NOT NULL, received_date TEXT NOT NULL, linked_receivable_id TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE sync_outbox (id TEXT PRIMARY KEY NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, operation TEXT NOT NULL, updated_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT);
    CREATE TABLE split_groups (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT, default_currency TEXT NOT NULL DEFAULT 'INR', is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE split_group_members (id TEXT PRIMARY KEY NOT NULL, group_id TEXT NOT NULL REFERENCES split_groups(id) ON DELETE CASCADE, display_name TEXT NOT NULL, phone TEXT, app_uid TEXT, is_app_user INTEGER NOT NULL DEFAULT 0, invite_status TEXT NOT NULL DEFAULT 'not_invited', is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
    CREATE TABLE expense_splits (id TEXT PRIMARY KEY NOT NULL, expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE, group_id TEXT REFERENCES split_groups(id) ON DELETE SET NULL, payer_uid TEXT, title TEXT NOT NULL, total_amount_minor INTEGER NOT NULL, split_method TEXT NOT NULL DEFAULT 'equal', participant_count INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE split_participants (id TEXT PRIMARY KEY NOT NULL, split_id TEXT NOT NULL REFERENCES expense_splits(id) ON DELETE CASCADE, display_name TEXT NOT NULL, phone TEXT, app_uid TEXT, is_app_user INTEGER NOT NULL DEFAULT 0, invite_status TEXT NOT NULL DEFAULT 'not_invited', share_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0, settlement_status TEXT NOT NULL DEFAULT 'unpaid', payment_method TEXT, paid_on TEXT, linked_income_id TEXT REFERENCES income_entries(id) ON DELETE SET NULL, updated_at TEXT NOT NULL);
    INSERT INTO categories (id, name, is_system) VALUES ('cat_dining', 'Dining', 1);
  `);

  return {
    async execAsync(sql: string) {
      raw.exec(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      raw.prepare(sql).run(...(params as any[]));
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return (raw.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as any[])) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      raw.exec('BEGIN TRANSACTION;');
      try {
        await task();
        raw.exec('COMMIT;');
      } catch (e) {
        raw.exec('ROLLBACK;');
        throw e;
      }
    },
  };
}

describe('splitGroupRepo & splitRepo SQLite integration', () => {
  let adapter: ReturnType<typeof createSplitTestDb>;

  beforeEach(() => {
    adapter = createSplitTestDb();
    (getDb as jest.Mock).mockResolvedValue(adapter);
  });

  it('creates groups, links members to app users, and preserves snapshot isolation', async () => {
    const group = await createSplitGroup({
      name: 'Lunch Gang',
      members: [
        { displayName: 'Arun', phone: '+91 98765 43210' },
        { displayName: 'Bala', phone: '9876500000' },
      ],
    });
    const members = await getSplitGroupMembers(group.id);
    expect(members).toHaveLength(2);
    expect(members[0].phone).toBe('9876543210');

    await linkGroupMemberToAppUser(members[0].id, 'uid-arun', '+91 98765 43210');
    const linked = await getSplitGroupMembers(group.id);
    expect(linked[0].is_app_user).toBe(1);
    expect(linked[0].invite_status).toBe('joined');

    await createExpenseWithAssetSync({
      id: 'exp-1',
      categoryId: 'cat_dining',
      assetId: null,
      scheduleId: null,
      amountMinor: 30000,
      expenseDate: '2026-12-28',
      expenseType: 'general',
    });

    const bundle = await createSplitForExpense({
      expenseId: 'exp-1',
      groupId: group.id,
      payerUid: 'uid-me',
      title: 'Team Lunch',
      totalAmountMinor: 30000,
      participants: [
        { key: 'me', displayName: 'Me', isAppUser: true, inviteStatus: 'joined', isPayerSelf: true, included: true },
        { key: 'arun', displayName: 'Arun', isAppUser: true, inviteStatus: 'joined', included: true },
        { key: 'bala', displayName: 'Bala', isAppUser: false, inviteStatus: 'not_invited', included: true },
      ],
    });
    expect(bundle.participants).toHaveLength(3);

    // Removing a member from the saved group MUST NOT mutate past split snapshot
    await removeGroupMember(members[1].id);
    const pastSplit = await getSplitDetail(bundle.split!.id);
    expect(pastSplit.participants).toHaveLength(3);
  });

  it('credits & rolls back income_entries on markParticipantPaid, undo, edit guard, and delete', async () => {
    await createExpenseWithAssetSync({
      id: 'exp-2',
      categoryId: 'cat_dining',
      assetId: null,
      scheduleId: null,
      amountMinor: 20000,
      expenseDate: '2026-12-28',
      expenseType: 'general',
    });

    const bundle = await createSplitForExpense({
      expenseId: 'exp-2',
      payerUid: 'uid-me',
      title: 'Dinner',
      totalAmountMinor: 20000,
      participants: [
        { key: 'me', displayName: 'Me', isAppUser: true, inviteStatus: 'joined', isPayerSelf: true, included: true },
        { key: 'friend', displayName: 'Ravi', isAppUser: false, inviteStatus: 'not_invited', included: true },
      ],
    });

    const ravi = bundle.participants.find((p) => p.display_name === 'Ravi')!;
    const paid = await markParticipantPaid(ravi.id, 'upi', '2026-12-28');
    expect(paid.paidMinor).toBe(10000);

    const incRowsAfterPay = await adapter.getAllAsync<any>(`SELECT * FROM income_entries`);
    expect(incRowsAfterPay).toHaveLength(1);
    expect(incRowsAfterPay[0].source_type).toBe('friend_repayment');
    expect(incRowsAfterPay[0].amount_minor).toBe(10000);

    // Editing total while a non-self participant is paid MUST throw
    await expect(
      updateExpenseWithScheduleRecalc({
        id: 'exp-2',
        categoryId: 'cat_dining',
        assetId: null,
        scheduleId: null,
        amountMinor: 30000,
        expenseDate: '2026-12-28',
        expenseType: 'general',
      })
    ).rejects.toThrow();

    // Undo rolls back linked income_entries row
    await undoParticipantPaid(ravi.id);
    const incAfterUndo = await adapter.getAllAsync<any>(`SELECT * FROM income_entries`);
    expect(incAfterUndo).toHaveLength(0);

    // Re-pay then delete parent expense -> linked income_entries deleted atomically!
    await markParticipantPaid(ravi.id, 'cash', '2026-12-28');
    await deleteExpenseWithScheduleRecalc('exp-2');
    const incAfterDelete = await adapter.getAllAsync<any>(`SELECT * FROM income_entries`);
    expect(incAfterDelete).toHaveLength(0);

    // Verify sync_outbox entries were enqueued
    const outboxRows = await adapter.getAllAsync<any>(`SELECT entity_type, operation FROM sync_outbox`);
    expect(outboxRows.some((r) => r.entity_type === 'splits')).toBe(true);
    expect(outboxRows.some((r) => r.entity_type === 'splitParticipants')).toBe(true);
    expect(outboxRows.some((r) => r.entity_type === 'incomeEntries')).toBe(true);
  });
});
