import { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db/client';
import {
  createIncomeEntry,
  getMonthlyIncomeTotal,
} from '../db/repositories/incomeRepo';
import {
  createReceivable,
  getPaymentsForReceivable,
  getReceivableSummary,
  recordReceivablePayment,
} from '../db/repositories/receivableRepo';
import {
  createRecurringBill,
  markRecurringBillPaid,
} from '../db/repositories/recurringRepo';

jest.mock('../db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('../services/syncService', () => ({
  scheduleBackgroundSync: jest.fn(),
}));

jest.mock('expo-crypto', () => {
  let seq = 1;
  return {
    randomUUID: () => `uuid-${seq++}`,
  };
});

function createPlanTestDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE categories (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT, is_system INTEGER NOT NULL DEFAULT 0, updated_at TEXT);
    CREATE TABLE assets (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, asset_type TEXT NOT NULL, brand TEXT, model TEXT, identifier_code TEXT, purchase_date TEXT, purchase_price_minor INTEGER NOT NULL DEFAULT 0, warranty_expires_on TEXT, current_odometer_km INTEGER, service_vendor_name TEXT, service_vendor_phone TEXT, household_id TEXT, is_archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE maintenance_schedules (id TEXT PRIMARY KEY NOT NULL, asset_id TEXT NOT NULL, title TEXT NOT NULL, schedule_kind TEXT NOT NULL, interval_months INTEGER, interval_km INTEGER, fixed_due_date TEXT, lead_days INTEGER NOT NULL DEFAULT 15, last_completed_on TEXT, last_odometer_km INTEGER, next_due_date TEXT, next_due_km INTEGER, snoozed_until TEXT, notification_ids_json TEXT NOT NULL DEFAULT '[]', is_active INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
    CREATE TABLE expenses (id TEXT PRIMARY KEY NOT NULL, category_id TEXT, asset_id TEXT, schedule_id TEXT, amount_minor INTEGER NOT NULL, expense_date TEXT NOT NULL, expense_type TEXT NOT NULL DEFAULT 'general', payment_method TEXT, odometer_km INTEGER, fuel_liters_ml INTEGER, household_id TEXT, merchant_name TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE sync_outbox (id TEXT PRIMARY KEY NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, operation TEXT NOT NULL, updated_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT);
    CREATE TABLE recurring_bills (id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, amount_minor INTEGER NOT NULL, interval_months INTEGER NOT NULL DEFAULT 1, next_due_date TEXT NOT NULL, category_id TEXT, bill_kind TEXT NOT NULL DEFAULT 'fixed', total_installments INTEGER, paid_installments INTEGER NOT NULL DEFAULT 0, notes TEXT, is_active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
    CREATE TABLE income_entries (id TEXT PRIMARY KEY NOT NULL, source_name TEXT NOT NULL, source_type TEXT NOT NULL DEFAULT 'salary', amount_minor INTEGER NOT NULL, received_date TEXT NOT NULL, linked_receivable_id TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE receivables (id TEXT PRIMARY KEY NOT NULL, person_name TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'loan', principal_minor INTEGER NOT NULL, collected_minor INTEGER NOT NULL DEFAULT 0, monthly_emi_minor INTEGER, total_months INTEGER, paid_months INTEGER NOT NULL DEFAULT 0, next_due_date TEXT, is_settled INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE receivable_payments (id TEXT PRIMARY KEY NOT NULL, receivable_id TEXT NOT NULL REFERENCES receivables(id) ON DELETE CASCADE, amount_minor INTEGER NOT NULL, paid_date TEXT NOT NULL, notes TEXT, created_at TEXT NOT NULL);
    INSERT INTO categories (id, name, is_system) VALUES ('cat_bills_emis', 'Bills & EMIs', 1), ('cat_utilities', 'Utilities', 1);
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

describe('Monthly Planner (EMIs, Income & Friends Dues)', () => {
  beforeEach(() => {
    (getDb as jest.Mock).mockResolvedValue(createPlanTestDb());
  });

  it('advances finite-tenure EMI and auto-completes on final payment', async () => {
    const emi = await createRecurringBill({
      title: 'Car EMI',
      amountMinor: 1500000, // ₹15,000
      intervalMonths: 1,
      nextDueDate: '2026-01-31',
      billKind: 'emi',
      totalInstallments: 2,
      paidInstallments: 0,
    });

    const p1 = await markRecurringBillPaid(emi, '2026-01-31');
    expect(p1.nextDueDate).toBe('2026-02-28');
    expect(p1.paidInstallments).toBe(1);
    expect(p1.completed).toBe(false);

    const p2 = await markRecurringBillPaid(
      { ...emi, next_due_date: p1.nextDueDate, paid_installments: p1.paidInstallments },
      '2026-02-28'
    );
    expect(p2.paidInstallments).toBe(2);
    expect(p2.completed).toBe(true);
  });

  it('tracks partial friend loan repayments (10000 -> 2000 -> 6000 -> 2000) and credits income', async () => {
    await createIncomeEntry({
      sourceName: 'Salary',
      sourceType: 'salary',
      amountMinor: 8000000, // ₹80,000
      receivedDate: '2026-12-01',
    });

    const loan = await createReceivable({
      personName: 'Ravi',
      title: 'Personal Loan',
      kind: 'loan',
      principalMinor: 1000000, // ₹10,000
    });

    const r1 = await recordReceivablePayment({
      receivableId: loan.id,
      amountMinor: 200000, // ₹2,000
      paidDate: '2026-12-05',
      notes: 'First partial',
    });
    expect(r1.remainingMinor).toBe(800000); // ₹8,000 pending
    expect(r1.settled).toBe(false);

    const r2 = await recordReceivablePayment({
      receivableId: loan.id,
      amountMinor: 600000, // ₹6,000
      paidDate: '2026-12-18',
    });
    expect(r2.remainingMinor).toBe(200000); // ₹2,000 pending
    expect(r2.settled).toBe(false);

    const r3 = await recordReceivablePayment({
      receivableId: loan.id,
      amountMinor: 200000, // ₹2,000
      paidDate: '2026-12-24',
    });
    expect(r3.remainingMinor).toBe(0);
    expect(r3.settled).toBe(true);

    const history = await getPaymentsForReceivable(loan.id);
    expect(history).toHaveLength(3);

    // Salary ₹80,000 + ₹10,000 collected = ₹90,000 total December income!
    const decIncome = await getMonthlyIncomeTotal('2026-12');
    expect(decIncome).toBe(9000000);
  });

  it('tracks friend credit-card EMI installments and rolls next_due_date forward', async () => {
    const cardEmi = await createReceivable({
      personName: 'Karthik',
      title: 'Phone Card EMI',
      kind: 'card_emi',
      principalMinor: 3600000, // ₹36,000
      totalMonths: 12,
      nextDueDate: '2026-12-10',
    });
    expect(cardEmi.monthly_emi_minor).toBe(300000); // ₹3,000/mo

    const step1 = await recordReceivablePayment({
      receivableId: cardEmi.id,
      amountMinor: 300000,
      paidDate: '2026-12-10',
    });
    expect(step1.paidMonths).toBe(1);
    expect(step1.remainingMinor).toBe(3300000);
    expect(step1.nextDueDate).toBe('2027-01-10');
    expect(step1.settled).toBe(false);

    const summary = await getReceivableSummary();
    expect(summary.openCount).toBe(1);
    expect(summary.totalPendingMinor).toBe(3300000);
    expect(summary.monthlyCardEmiMinor).toBe(300000);
  });
});
