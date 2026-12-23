import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { addMonthsClamped, isValidIsoDate } from '../../utils/dates';
import { createExpenseWithAssetSync } from './expenseRepo';

export type BillKind =
  | 'emi'
  | 'class_fee'
  | 'utility_bill'
  | 'chit_gold'
  | 'subscription'
  | 'fixed';

export const BILL_KIND_OPTIONS: { key: BillKind; label: string; defaultCategoryId: string }[] = [
  { key: 'emi', label: 'EMI', defaultCategoryId: 'cat_bills_emis' },
  { key: 'class_fee', label: 'Child Class', defaultCategoryId: 'cat_education' },
  { key: 'utility_bill', label: 'Mobile / Broadband', defaultCategoryId: 'cat_utilities' },
  { key: 'chit_gold', label: 'Chit / Gold', defaultCategoryId: 'cat_investments' },
  { key: 'subscription', label: 'Subscription', defaultCategoryId: 'cat_utilities' },
  { key: 'fixed', label: 'Other Fixed', defaultCategoryId: 'cat_utilities' },
];

export interface RecurringBillRow {
  id: string;
  title: string;
  amount_minor: number;
  interval_months: number;
  next_due_date: string;
  category_id: string | null;
  bill_kind: BillKind;
  total_installments: number | null;
  paid_installments: number;
  notes: string | null;
  is_active: number;
  updated_at: string;
}

export async function listRecurringBills(includeCompleted = false): Promise<RecurringBillRow[]> {
  const db = await getDb();
  const where = includeCompleted ? '' : 'WHERE is_active = 1';
  return db.getAllAsync<RecurringBillRow>(
    `SELECT id, title, amount_minor, interval_months, next_due_date, category_id,
            COALESCE(bill_kind, 'fixed') AS bill_kind,
            total_installments,
            COALESCE(paid_installments, 0) AS paid_installments,
            notes, is_active, updated_at
     FROM recurring_bills
     ${where}
     ORDER BY is_active DESC, next_due_date ASC, title ASC`
  );
}

export async function getMonthlyFixedCommitmentTotal(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ total_minor: number }>(
    `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
     FROM recurring_bills
     WHERE is_active = 1 AND interval_months = 1`
  );
  return row?.total_minor ?? 0;
}

export async function createRecurringBill(input: {
  title: string;
  amountMinor: number;
  intervalMonths: number;
  nextDueDate: string;
  categoryId?: string | null;
  billKind?: BillKind;
  totalInstallments?: number | null;
  paidInstallments?: number;
  notes?: string | null;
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
  const totalInst =
    input.totalInstallments != null && input.totalInstallments > 0
      ? Math.round(input.totalInstallments)
      : null;
  const paidInst = Math.max(0, Math.round(input.paidInstallments ?? 0));
  if (totalInst != null && paidInst > totalInst) {
    throw new Error('Paid installments cannot exceed total installments.');
  }

  const billKind: BillKind = input.billKind ?? 'fixed';
  const defaultCat =
    BILL_KIND_OPTIONS.find((k) => k.key === billKind)?.defaultCategoryId ?? 'cat_utilities';
  const id = Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const isActive = totalInst != null && paidInst >= totalInst ? 0 : 1;

  const db = await getDb();
  await db.runAsync(
    `INSERT INTO recurring_bills (
       id, title, amount_minor, interval_months, next_due_date, category_id,
       bill_kind, total_installments, paid_installments, notes, is_active, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      title,
      input.amountMinor,
      input.intervalMonths,
      input.nextDueDate,
      input.categoryId ?? defaultCat,
      billKind,
      totalInst,
      paidInst,
      input.notes?.trim() || null,
      isActive,
      nowIso,
    ]
  );

  return {
    id,
    title,
    amount_minor: input.amountMinor,
    interval_months: input.intervalMonths,
    next_due_date: input.nextDueDate,
    category_id: input.categoryId ?? defaultCat,
    bill_kind: billKind,
    total_installments: totalInst,
    paid_installments: paidInst,
    notes: input.notes?.trim() || null,
    is_active: isActive,
    updated_at: nowIso,
  };
}

/**
 * Logs an expense for the recurring bill / EMI, increments `paid_installments`,
 * advances `next_due_date` with month-end clamping, and marks finite-tenure EMIs
 * completed (`is_active = 0`) when the final installment is paid.
 */
export async function markRecurringBillPaid(
  bill: RecurringBillRow,
  paidDateStr: string
): Promise<{ nextDueDate: string; paidInstallments: number; completed: boolean }> {
  const nextDueDate = addMonthsClamped(
    isValidIsoDate(bill.next_due_date) ? bill.next_due_date : paidDateStr,
    bill.interval_months
  );
  const nextPaid = (bill.paid_installments ?? 0) + 1;
  const completed = bill.total_installments != null && nextPaid >= bill.total_installments;
  const noteSuffix = bill.total_installments
    ? ` (${nextPaid}/${bill.total_installments})`
    : ' (recurring)';

  await createExpenseWithAssetSync({
    id: Crypto.randomUUID(),
    categoryId: bill.category_id ?? 'cat_utilities',
    assetId: null,
    scheduleId: null,
    amountMinor: bill.amount_minor,
    expenseDate: paidDateStr,
    expenseType: 'general',
    paymentMethod: 'upi',
    notes: `${bill.title}${noteSuffix}`,
  });

  const db = await getDb();
  await db.runAsync(
    `UPDATE recurring_bills
     SET next_due_date = ?,
         paid_installments = ?,
         is_active = ?,
         updated_at = ?
     WHERE id = ?`,
    [nextDueDate, nextPaid, completed ? 0 : 1, new Date().toISOString(), bill.id]
  );

  return { nextDueDate, paidInstallments: nextPaid, completed };
}

export async function deleteRecurringBill(billId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM recurring_bills WHERE id = ?`, [billId]);
}
