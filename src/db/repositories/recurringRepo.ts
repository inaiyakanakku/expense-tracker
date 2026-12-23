import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { addMonthsClamped, isValidIsoDate } from '../../utils/dates';
import { createExpenseWithAssetSync } from './expenseRepo';

export interface RecurringBillRow {
  id: string;
  title: string;
  amount_minor: number;
  interval_months: number;
  next_due_date: string;
  category_id: string | null;
  is_active: number;
  updated_at: string;
}

export async function listRecurringBills(): Promise<RecurringBillRow[]> {
  const db = await getDb();
  return db.getAllAsync<RecurringBillRow>(
    `SELECT id, title, amount_minor, interval_months, next_due_date, category_id, is_active, updated_at
     FROM recurring_bills
     WHERE is_active = 1
     ORDER BY next_due_date ASC, title ASC`
  );
}

export async function createRecurringBill(input: {
  title: string;
  amountMinor: number;
  intervalMonths: number;
  nextDueDate: string;
  categoryId?: string | null;
}): Promise<RecurringBillRow> {
  const title = input.title.trim();
  if (!title) throw new Error('Bill title is required.');
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Bill amount must be greater than zero.');
  }
  if (!Number.isInteger(input.intervalMonths) || input.intervalMonths < 1 || input.intervalMonths > 120) {
    throw new Error('Interval months must be between 1 and 120.');
  }
  if (!isValidIsoDate(input.nextDueDate)) {
    throw new Error('Due date must be a valid YYYY-MM-DD calendar date.');
  }

  const id = Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO recurring_bills (id, title, amount_minor, interval_months, next_due_date, category_id, is_active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, title, input.amountMinor, input.intervalMonths, input.nextDueDate, input.categoryId ?? 'cat_utilities', nowIso]
  );

  return {
    id,
    title,
    amount_minor: input.amountMinor,
    interval_months: input.intervalMonths,
    next_due_date: input.nextDueDate,
    category_id: input.categoryId ?? 'cat_utilities',
    is_active: 1,
    updated_at: nowIso,
  };
}

/**
 * Logs an expense for the recurring bill and advances `next_due_date`
 * using local month-end clamped calendar math.
 */
export async function markRecurringBillPaid(
  bill: RecurringBillRow,
  paidDateStr: string
): Promise<string> {
  const nextDue = addMonthsClamped(
    isValidIsoDate(bill.next_due_date) ? bill.next_due_date : paidDateStr,
    bill.interval_months
  );
  await createExpenseWithAssetSync({
    id: Crypto.randomUUID(),
    categoryId: bill.category_id ?? 'cat_utilities',
    assetId: null,
    scheduleId: null,
    amountMinor: bill.amount_minor,
    expenseDate: paidDateStr,
    expenseType: 'general',
    paymentMethod: 'upi',
    notes: `${bill.title} (recurring bill)`,
  });

  const db = await getDb();
  await db.runAsync(
    `UPDATE recurring_bills SET next_due_date = ?, updated_at = ? WHERE id = ?`,
    [nextDue, new Date().toISOString(), bill.id]
  );
  return nextDue;
}

export async function deleteRecurringBill(billId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM recurring_bills WHERE id = ?`, [billId]);
}
