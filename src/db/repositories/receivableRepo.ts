import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { scheduleBackgroundSync } from '../../services/syncService';
import { addMonthsClamped, isValidIsoDate } from '../../utils/dates';

export type ReceivableKind = 'loan' | 'card_emi';

export interface ReceivableRow {
  id: string;
  person_name: string;
  title: string;
  kind: ReceivableKind;
  principal_minor: number;
  collected_minor: number;
  monthly_emi_minor: number | null;
  total_months: number | null;
  paid_months: number;
  next_due_date: string | null;
  is_settled: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReceivablePaymentRow {
  id: string;
  receivable_id: string;
  amount_minor: number;
  paid_date: string;
  notes: string | null;
  created_at: string;
}

export interface ReceivableSummary {
  openCount: number;
  totalPendingMinor: number;
  totalCollectedMinor: number;
  monthlyCardEmiMinor: number;
}

export async function listReceivables(includeSettled = false): Promise<ReceivableRow[]> {
  const db = await getDb();
  const where = includeSettled ? '' : 'WHERE is_settled = 0';
  return db.getAllAsync<ReceivableRow>(
    `SELECT id, person_name, title, kind, principal_minor, collected_minor,
            monthly_emi_minor, total_months, paid_months, next_due_date,
            is_settled, notes, created_at, updated_at
     FROM receivables
     ${where}
     ORDER BY is_settled ASC, COALESCE(next_due_date, '9999-12-31') ASC, person_name ASC`
  );
}

export async function getReceivableSummary(): Promise<ReceivableSummary> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    open_count: number;
    pending_minor: number;
    collected_minor: number;
    monthly_emi_minor: number;
  }>(
    `SELECT
       COUNT(*) AS open_count,
       COALESCE(SUM(MAX(0, principal_minor - collected_minor)), 0) AS pending_minor,
       COALESCE(SUM(collected_minor), 0) AS collected_minor,
       COALESCE(SUM(CASE WHEN kind = 'card_emi' THEN COALESCE(monthly_emi_minor, 0) ELSE 0 END), 0) AS monthly_emi_minor
     FROM receivables
     WHERE is_settled = 0`
  );
  return {
    openCount: row?.open_count ?? 0,
    totalPendingMinor: row?.pending_minor ?? 0,
    totalCollectedMinor: row?.collected_minor ?? 0,
    monthlyCardEmiMinor: row?.monthly_emi_minor ?? 0,
  };
}

export async function createReceivable(input: {
  personName: string;
  title: string;
  kind: ReceivableKind;
  principalMinor: number;
  monthlyEmiMinor?: number | null;
  totalMonths?: number | null;
  nextDueDate?: string | null;
  notes?: string | null;
}): Promise<ReceivableRow> {
  const personName = input.personName.trim();
  const title = input.title.trim();
  if (!personName) throw new Error('Friend / person name is required.');
  if (!title) throw new Error('Description is required (e.g. Phone Card EMI or Personal Loan).');
  if (!Number.isInteger(input.principalMinor) || input.principalMinor <= 0) {
    throw new Error('Total amount must be greater than zero.');
  }
  if (input.nextDueDate && !isValidIsoDate(input.nextDueDate)) {
    throw new Error('Next due date must be a valid YYYY-MM-DD calendar date.');
  }

  const totalMonths =
    input.kind === 'card_emi' && input.totalMonths != null && input.totalMonths > 0
      ? Math.round(input.totalMonths)
      : null;
  const monthlyEmiMinor =
    input.kind === 'card_emi'
      ? input.monthlyEmiMinor != null && input.monthlyEmiMinor > 0
        ? input.monthlyEmiMinor
        : totalMonths
        ? Math.round(input.principalMinor / totalMonths)
        : null
      : null;

  const id = Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO receivables (
       id, person_name, title, kind, principal_minor, collected_minor,
       monthly_emi_minor, total_months, paid_months, next_due_date,
       is_settled, notes, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0, ?, 0, ?, ?, ?)`,
    [
      id,
      personName,
      title,
      input.kind,
      input.principalMinor,
      monthlyEmiMinor,
      totalMonths,
      input.nextDueDate?.trim() || null,
      input.notes?.trim() || null,
      nowIso,
      nowIso,
    ]
  );

  return {
    id,
    person_name: personName,
    title,
    kind: input.kind,
    principal_minor: input.principalMinor,
    collected_minor: 0,
    monthly_emi_minor: monthlyEmiMinor,
    total_months: totalMonths,
    paid_months: 0,
    next_due_date: input.nextDueDate?.trim() || null,
    is_settled: 0,
    notes: input.notes?.trim() || null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

/**
 * Records a full or partial payment from a friend atomically inside a transaction:
 * 1. Inserts a `receivable_payments` history row.
 * 2. Updates `collected_minor` (and for `card_emi`, increments `paid_months` and rolls `next_due_date` forward).
 * 3. Marks `is_settled = 1` automatically when `collected_minor >= principal_minor`.
 * 4. Credits `income_entries` as `friend_repayment` so collected amounts count as monthly income.
 */
export async function recordReceivablePayment(input: {
  receivableId: string;
  amountMinor: number;
  paidDate: string;
  notes?: string | null;
  recordAsIncome?: boolean;
}): Promise<{
  collectedMinor: number;
  remainingMinor: number;
  paidMonths: number;
  nextDueDate: string | null;
  settled: boolean;
}> {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }
  if (!isValidIsoDate(input.paidDate)) {
    throw new Error('Payment date must be a valid YYYY-MM-DD calendar date.');
  }

  const db = await getDb();
  const nowIso = new Date().toISOString();
  let result = {
    collectedMinor: 0,
    remainingMinor: 0,
    paidMonths: 0,
    nextDueDate: null as string | null,
    settled: false,
  };

  await db.withTransactionAsync(async () => {
    const rec = await db.getFirstAsync<ReceivableRow>(
      `SELECT id, person_name, title, kind, principal_minor, collected_minor,
              monthly_emi_minor, total_months, paid_months, next_due_date,
              is_settled, notes, created_at, updated_at
       FROM receivables
       WHERE id = ?`,
      [input.receivableId]
    );
    if (!rec) throw new Error('Receivable record not found.');

    const paymentId = Crypto.randomUUID();
    await db.runAsync(
      `INSERT INTO receivable_payments (id, receivable_id, amount_minor, paid_date, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [paymentId, rec.id, input.amountMinor, input.paidDate, input.notes?.trim() || null, nowIso]
    );

    const newCollected = rec.collected_minor + input.amountMinor;
    const remaining = Math.max(0, rec.principal_minor - newCollected);
    const settled = remaining === 0;
    const newPaidMonths = rec.kind === 'card_emi' ? rec.paid_months + 1 : rec.paid_months;
    const newNextDue =
      rec.kind === 'card_emi' && !settled
        ? addMonthsClamped(
            rec.next_due_date && isValidIsoDate(rec.next_due_date)
              ? rec.next_due_date
              : input.paidDate,
            1
          )
        : settled
        ? null
        : rec.next_due_date;

    await db.runAsync(
      `UPDATE receivables
       SET collected_minor = ?,
           paid_months = ?,
           next_due_date = ?,
           is_settled = ?,
           updated_at = ?
       WHERE id = ?`,
      [newCollected, newPaidMonths, newNextDue, settled ? 1 : 0, nowIso, rec.id]
    );

    if (input.recordAsIncome !== false) {
      const incomeId = Crypto.randomUUID();
      await db.runAsync(
        `INSERT INTO income_entries (
           id, source_name, source_type, amount_minor, received_date,
           linked_receivable_id, notes, created_at, updated_at
         ) VALUES (?, ?, 'friend_repayment', ?, ?, ?, ?, ?, ?)`,
        [
          incomeId,
          `${rec.person_name} · ${rec.title}`,
          input.amountMinor,
          input.paidDate,
          rec.id,
          input.notes?.trim() ||
            (rec.kind === 'card_emi'
              ? `EMI payment #${newPaidMonths}${rec.total_months ? `/${rec.total_months}` : ''}`
              : remaining > 0
              ? `Partial repayment (${remaining / 100} pending)`
              : 'Final repayment (settled)'),
          nowIso,
          nowIso,
        ]
      );
      await enqueueSyncOutbox(db, 'incomeEntries', incomeId, 'upsert', nowIso);
    }

    result = {
      collectedMinor: newCollected,
      remainingMinor: remaining,
      paidMonths: newPaidMonths,
      nextDueDate: newNextDue,
      settled,
    };
  });

  if (input.recordAsIncome !== false) {
    scheduleBackgroundSync();
  }
  return result;
}

export async function getPaymentsForReceivable(
  receivableId: string
): Promise<ReceivablePaymentRow[]> {
  const db = await getDb();
  return db.getAllAsync<ReceivablePaymentRow>(
    `SELECT id, receivable_id, amount_minor, paid_date, notes, created_at
     FROM receivable_payments
     WHERE receivable_id = ?
     ORDER BY paid_date DESC, created_at DESC`,
    [receivableId]
  );
}

export async function deleteReceivable(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM receivables WHERE id = ?`, [id]);
}
