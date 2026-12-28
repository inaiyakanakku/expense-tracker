import type { SQLiteDatabase } from 'expo-sqlite';
import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { scheduleBackgroundSync } from '../../services/syncService';
import { isValidIsoDate } from '../../utils/dates';
import {
  DraftSplitParticipant,
  SplitPaymentMethod,
  SplitSettlementStatus,
  SplitSummaryCounts,
  calculateEqualShares,
  computeSplitSummary,
  resolveDraftParticipants,
} from '../../utils/splitMath';
import { normalizePhone } from './splitGroupRepo';

export interface ExpenseSplitRow {
  id: string;
  expense_id: string;
  group_id: string | null;
  payer_uid: string | null;
  title: string;
  total_amount_minor: number;
  split_method: string;
  participant_count: number;
  created_at: string;
  updated_at: string;
}

export interface SplitParticipantRow {
  id: string;
  split_id: string;
  display_name: string;
  phone: string | null;
  app_uid: string | null;
  is_app_user: number;
  invite_status: string;
  share_minor: number;
  paid_minor: number;
  settlement_status: SplitSettlementStatus;
  payment_method: string | null;
  paid_on: string | null;
  linked_income_id: string | null;
  updated_at: string;
}

export interface SplitDetailBundle {
  split: ExpenseSplitRow | null;
  participants: SplitParticipantRow[];
  summary: SplitSummaryCounts;
}

export interface SplitListSummaryItem extends ExpenseSplitRow, SplitSummaryCounts {}

export interface CreateSplitInput {
  expenseId: string;
  groupId?: string | null;
  payerUid?: string | null;
  title: string;
  totalAmountMinor: number;
  participants: DraftSplitParticipant[];
}

/**
 * Inserts an `expense_splits` header and snapshot `split_participants` rows
 * inside an existing SQLite transaction so expense + split commit atomically.
 */
export async function createSplitForExpenseInTx(
  db: SQLiteDatabase,
  input: CreateSplitInput,
  nowIso: string = new Date().toISOString()
): Promise<SplitDetailBundle> {
  if (!Number.isInteger(input.totalAmountMinor) || input.totalAmountMinor <= 0) {
    throw new Error('totalAmountMinor must be a positive integer.');
  }
  const title = input.title.trim();
  if (!title) throw new Error('Split title is required.');

  const resolved = resolveDraftParticipants(input.totalAmountMinor, input.participants);
  const splitId = Crypto.randomUUID();
  const participantRows: SplitParticipantRow[] = [];

  await db.runAsync(
    `INSERT INTO expense_splits (
       id, expense_id, group_id, payer_uid, title, total_amount_minor,
       split_method, participant_count, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'equal', ?, ?, ?)`,
    [
      splitId,
      input.expenseId,
      input.groupId ?? null,
      input.payerUid ?? null,
      title,
      input.totalAmountMinor,
      resolved.length,
      nowIso,
      nowIso,
    ]
  );
  await enqueueSyncOutbox(db, 'splits', splitId, 'upsert', nowIso);

  for (const p of resolved) {
    const partId = Crypto.randomUUID();
    const phone = normalizePhone(p.phone);
    const isAppUserInt = p.isAppUser ? 1 : 0;
    const paidMinor = p.settlementStatus === 'payer_self' ? p.shareMinor : 0;

    await db.runAsync(
      `INSERT INTO split_participants (
         id, split_id, display_name, phone, app_uid, is_app_user, invite_status,
         share_minor, paid_minor, settlement_status, payment_method, paid_on,
         linked_income_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
      [
        partId,
        splitId,
        p.displayName,
        phone,
        p.appUid,
        isAppUserInt,
        p.inviteStatus,
        p.shareMinor,
        paidMinor,
        p.settlementStatus,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'splitParticipants', partId, 'upsert', nowIso);

    participantRows.push({
      id: partId,
      split_id: splitId,
      display_name: p.displayName,
      phone,
      app_uid: p.appUid,
      is_app_user: isAppUserInt,
      invite_status: p.inviteStatus,
      share_minor: p.shareMinor,
      paid_minor: paidMinor,
      settlement_status: p.settlementStatus,
      payment_method: null,
      paid_on: null,
      linked_income_id: null,
      updated_at: nowIso,
    });
  }

  return {
    split: {
      id: splitId,
      expense_id: input.expenseId,
      group_id: input.groupId ?? null,
      payer_uid: input.payerUid ?? null,
      title,
      total_amount_minor: input.totalAmountMinor,
      split_method: 'equal',
      participant_count: resolved.length,
      created_at: nowIso,
      updated_at: nowIso,
    },
    participants: participantRows,
    summary: computeSplitSummary(participantRows),
  };
}

/**
 * Inserts an `expense_splits` header and snapshot `split_participants` rows
 * atomically inside `withTransactionAsync`.
 */
export async function createSplitForExpense(
  input: CreateSplitInput
): Promise<SplitDetailBundle> {
  const db = await getDb();
  let bundle!: SplitDetailBundle;
  await db.withTransactionAsync(async () => {
    bundle = await createSplitForExpenseInTx(db, input);
  });
  scheduleBackgroundSync();
  return bundle;
}

export async function getSplitDetail(splitId: string): Promise<SplitDetailBundle> {
  const db = await getDb();
  const split = await db.getFirstAsync<ExpenseSplitRow>(
    `SELECT * FROM expense_splits WHERE id = ?`,
    [splitId]
  );
  if (!split) {
    return {
      split: null,
      participants: [],
      summary: computeSplitSummary([]),
    };
  }
  const participants = await db.getAllAsync<SplitParticipantRow>(
    `SELECT * FROM split_participants WHERE split_id = ? ORDER BY settlement_status = 'payer_self' DESC, display_name ASC`,
    [splitId]
  );
  return {
    split,
    participants,
    summary: computeSplitSummary(participants),
  };
}

export async function getSplitByExpenseId(expenseId: string): Promise<ExpenseSplitRow | null> {
  const db = await getDb();
  return db.getFirstAsync<ExpenseSplitRow>(
    `SELECT * FROM expense_splits WHERE expense_id = ? LIMIT 1`,
    [expenseId]
  );
}

export async function listSplitsSummary(): Promise<SplitListSummaryItem[]> {
  const db = await getDb();
  const splits = await db.getAllAsync<ExpenseSplitRow>(
    `SELECT * FROM expense_splits ORDER BY created_at DESC`
  );
  const results: SplitListSummaryItem[] = [];
  for (const s of splits) {
    const participants = await db.getAllAsync<SplitParticipantRow>(
      `SELECT is_app_user, share_minor, paid_minor, settlement_status FROM split_participants WHERE split_id = ?`,
      [s.id]
    );
    results.push({
      ...s,
      ...computeSplitSummary(participants),
    });
  }
  return results;
}

/**
 * Marks a non-self split participant as Paid atomically:
 * 1. Inserts a `friend_repayment` row into `income_entries`.
 * 2. Updates `split_participants` with `settlement_status = 'paid'`, `paid_minor`, `payment_method`, `paid_on`, and `linked_income_id`.
 * 3. Enqueues both updates into `sync_outbox`.
 */
export async function markParticipantPaid(
  participantId: string,
  paymentMethod: SplitPaymentMethod,
  paidOn: string
): Promise<{ linkedIncomeId: string; paidMinor: number }> {
  if (!isValidIsoDate(paidOn)) {
    throw new Error('paidOn must be a valid local YYYY-MM-DD calendar date.');
  }
  const db = await getDb();
  const nowIso = new Date().toISOString();
  let linkedIncomeId = '';
  let paidMinor = 0;

  await db.withTransactionAsync(async () => {
    const part = await db.getFirstAsync<SplitParticipantRow & { split_title: string }>(
      `SELECT p.*, s.title AS split_title
       FROM split_participants p
       JOIN expense_splits s ON s.id = p.split_id
       WHERE p.id = ?`,
      [participantId]
    );
    if (!part) throw new Error('Split participant not found.');
    if (part.settlement_status === 'payer_self') {
      throw new Error('Cannot mark payer self row as paid.');
    }
    if (part.settlement_status === 'paid') {
      linkedIncomeId = part.linked_income_id ?? '';
      paidMinor = part.paid_minor;
      return;
    }

    linkedIncomeId = Crypto.randomUUID();
    paidMinor = part.share_minor;

    await db.runAsync(
      `INSERT INTO income_entries (
         id, source_name, source_type, amount_minor, received_date,
         linked_receivable_id, notes, created_at, updated_at
       ) VALUES (?, ?, 'friend_repayment', ?, ?, NULL, ?, ?, ?)`,
      [
        linkedIncomeId,
        `${part.display_name} · ${part.split_title}`,
        paidMinor,
        paidOn,
        `Split settlement (${paymentMethod.toUpperCase()})`,
        nowIso,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'incomeEntries', linkedIncomeId, 'upsert', nowIso);

    await db.runAsync(
      `UPDATE split_participants
       SET settlement_status = 'paid',
           paid_minor = ?,
           payment_method = ?,
           paid_on = ?,
           linked_income_id = ?,
           updated_at = ?
       WHERE id = ?`,
      [paidMinor, paymentMethod, paidOn, linkedIncomeId, nowIso, participantId]
    );
    await enqueueSyncOutbox(db, 'splitParticipants', participantId, 'upsert', nowIso);
  });

  scheduleBackgroundSync();
  return { linkedIncomeId, paidMinor };
}

/**
 * Undoes a paid settlement atomically: deletes the linked `income_entries` row
 * and resets `split_participants` back to `unpaid`.
 */
export async function undoParticipantPaid(participantId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const part = await db.getFirstAsync<SplitParticipantRow>(
      `SELECT * FROM split_participants WHERE id = ?`,
      [participantId]
    );
    if (!part) throw new Error('Split participant not found.');
    if (part.settlement_status === 'payer_self') {
      throw new Error('Cannot undo payer self row.');
    }

    await db.runAsync(
      `UPDATE split_participants
       SET settlement_status = 'unpaid',
           paid_minor = 0,
           payment_method = NULL,
           paid_on = NULL,
           linked_income_id = NULL,
           updated_at = ?
       WHERE id = ?`,
      [nowIso, participantId]
    );
    await enqueueSyncOutbox(db, 'splitParticipants', participantId, 'upsert', nowIso);

    if (part.linked_income_id) {
      await db.runAsync(`DELETE FROM income_entries WHERE id = ?`, [part.linked_income_id]);
      await enqueueSyncOutbox(db, 'incomeEntries', part.linked_income_id, 'delete', nowIso);
    }
  });

  scheduleBackgroundSync();
}

/**
 * Helper called inside `deleteExpenseWithScheduleRecalc`'s transaction so removing a split expense
 * explicitly removes every linked `friend_repayment` row in `income_entries` and enqueues tombstones.
 */
export async function deleteSplitLinkedRepaymentsForExpense(
  db: SQLiteDatabase,
  expenseId: string,
  nowIso: string = new Date().toISOString()
): Promise<number> {
  const splits = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM expense_splits WHERE expense_id = ?`,
    [expenseId]
  );
  if (splits.length === 0) return 0;

  let removedIncomeCount = 0;
  for (const s of splits) {
    const parts = await db.getAllAsync<{ id: string; linked_income_id: string | null }>(
      `SELECT id, linked_income_id FROM split_participants WHERE split_id = ?`,
      [s.id]
    );
    for (const p of parts) {
      if (p.linked_income_id) {
        await db.runAsync(`DELETE FROM income_entries WHERE id = ?`, [p.linked_income_id]);
        await enqueueSyncOutbox(db, 'incomeEntries', p.linked_income_id, 'delete', nowIso);
        removedIncomeCount += 1;
      }
      await enqueueSyncOutbox(db, 'splitParticipants', p.id, 'delete', nowIso);
    }
    await enqueueSyncOutbox(db, 'splits', s.id, 'delete', nowIso);
  }
  return removedIncomeCount;
}

/**
 * Recalculates split shares when the parent expense total is edited.
 * Throws if any non-self participant has already paid, protecting financial consistency.
 */
export async function syncSplitTotalForExpenseEdit(
  db: SQLiteDatabase,
  expenseId: string,
  newTotalMinor: number,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  const split = await db.getFirstAsync<ExpenseSplitRow>(
    `SELECT * FROM expense_splits WHERE expense_id = ? LIMIT 1`,
    [expenseId]
  );
  if (!split || split.total_amount_minor === newTotalMinor) return;

  const participants = await db.getAllAsync<SplitParticipantRow>(
    `SELECT * FROM split_participants WHERE split_id = ? ORDER BY rowid ASC`,
    [split.id]
  );
  const hasPaidNonSelf = participants.some((p) => p.settlement_status === 'paid');
  if (hasPaidNonSelf) {
    throw new Error(
      'Cannot change the total of a split expense after participants have already paid. Undo payments first.'
    );
  }

  const shares = calculateEqualShares(newTotalMinor, participants.length);
  await db.runAsync(
    `UPDATE expense_splits SET total_amount_minor = ?, updated_at = ? WHERE id = ?`,
    [newTotalMinor, nowIso, split.id]
  );
  await enqueueSyncOutbox(db, 'splits', split.id, 'upsert', nowIso);

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    const paidMinor = p.settlement_status === 'payer_self' ? shares[i] : 0;
    await db.runAsync(
      `UPDATE split_participants SET share_minor = ?, paid_minor = ?, updated_at = ? WHERE id = ?`,
      [shares[i], paidMinor, nowIso, p.id]
    );
    await enqueueSyncOutbox(db, 'splitParticipants', p.id, 'upsert', nowIso);
  }
}
