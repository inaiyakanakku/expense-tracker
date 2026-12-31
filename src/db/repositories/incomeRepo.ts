import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { scheduleBackgroundSync } from '../../services/syncService';
import { isValidIsoDate } from '../../utils/dates';

export type IncomeSourceType =
  | 'salary'
  | 'freelance'
  | 'investment'
  | 'friend_repayment'
  | 'other';

export const INCOME_SOURCE_OPTIONS: { key: IncomeSourceType; label: string }[] = [
  { key: 'salary', label: 'Salary' },
  { key: 'freelance', label: 'Freelance / Bonus' },
  { key: 'investment', label: 'Rent / Dividend' },
  { key: 'friend_repayment', label: 'Friend Repayment' },
  { key: 'other', label: 'Other Income' },
];

export interface IncomeEntryRow {
  id: string;
  source_name: string;
  source_type: IncomeSourceType;
  amount_minor: number;
  received_date: string;
  linked_receivable_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export async function listIncomeEntries(yearMonth: string): Promise<IncomeEntryRow[]> {
  const db = await getDb();
  return db.getAllAsync<IncomeEntryRow>(
    `SELECT id, source_name, source_type, amount_minor, received_date,
            linked_receivable_id, notes, created_at, updated_at
     FROM income_entries
     WHERE received_date LIKE ? || '%'
     ORDER BY received_date DESC, created_at DESC`,
    [yearMonth]
  );
}

export async function getMonthlyIncomeTotal(yearMonth: string): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ total_minor: number }>(
    `SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
     FROM income_entries
     WHERE received_date LIKE ? || '%'`,
    [yearMonth]
  );
  return row?.total_minor ?? 0;
}

export async function createIncomeEntry(input: {
  sourceName: string;
  sourceType: IncomeSourceType;
  amountMinor: number;
  receivedDate: string;
  linkedReceivableId?: string | null;
  notes?: string | null;
}): Promise<IncomeEntryRow> {
  const sourceName = input.sourceName.trim();
  if (!sourceName) throw new Error('Income source name is required.');
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Income amount must be greater than zero.');
  }
  if (!isValidIsoDate(input.receivedDate)) {
    throw new Error('Received date must be a valid YYYY-MM-DD calendar date.');
  }

  const id = Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO income_entries (
         id, source_name, source_type, amount_minor, received_date,
         linked_receivable_id, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        sourceName,
        input.sourceType,
        input.amountMinor,
        input.receivedDate,
        input.linkedReceivableId ?? null,
        input.notes?.trim() || null,
        nowIso,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'incomeEntries', id, 'upsert', nowIso);
  });
  scheduleBackgroundSync();

  return {
    id,
    source_name: sourceName,
    source_type: input.sourceType,
    amount_minor: input.amountMinor,
    received_date: input.receivedDate,
    linked_receivable_id: input.linkedReceivableId ?? null,
    notes: input.notes?.trim() || null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export async function deleteIncomeEntry(id: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM income_entries WHERE id = ?`, [id]);
    await enqueueSyncOutbox(db, 'incomeEntries', id, 'delete', nowIso);
  });
  scheduleBackgroundSync();
}
