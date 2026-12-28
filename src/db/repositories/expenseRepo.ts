import type { SQLiteDatabase } from 'expo-sqlite';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { computeNextDueDate } from '../../services/notifications';
import { deleteLocalReceiptFile } from '../../services/attachments';
import { scheduleBackgroundSync } from '../../services/syncService';
import { ExpenseType, ScheduleKind } from '../../types/models';
import { isValidIsoDate } from '../../utils/dates';
import { syncScheduleNotificationsById } from './scheduleRepo';
import {
  createSplitForExpenseInTx,
  deleteSplitLinkedRepaymentsForExpense,
  syncSplitTotalForExpenseEdit,
} from './splitRepo';
import type { DraftSplitParticipant } from '../../utils/splitMath';

export interface SaveExpenseSplitInput {
  groupId?: string | null;
  payerUid?: string | null;
  title: string;
  participants: DraftSplitParticipant[];
}

export interface SaveExpenseInput {
  id: string;
  categoryId: string | null;
  assetId: string | null;
  scheduleId: string | null;
  amountMinor: number;
  expenseDate: string;
  expenseType: ExpenseType;
  paymentMethod?: string | null;
  odometerKm?: number | null;
  fuelLitersMl?: number | null;
  merchantName?: string | null;
  notes?: string | null;
  allowLowerOdometer?: boolean;
  split?: SaveExpenseSplitInput | null;
}

export interface EditableExpenseRecord {
  id: string;
  category_id: string | null;
  asset_id: string | null;
  schedule_id: string | null;
  amount_minor: number;
  expense_date: string;
  expense_type: ExpenseType;
  payment_method: string | null;
  odometer_km: number | null;
  fuel_liters_ml: number | null;
  merchant_name: string | null;
  notes: string | null;
  attachment_id: string | null;
  attachment_uri: string | null;
}

interface ScheduleRecalcRow {
  id: string;
  asset_id: string;
  asset_name: string;
  purchase_date: string | null;
  current_odometer_km: number | null;
  title: string;
  schedule_kind: ScheduleKind;
  interval_months: number | null;
  interval_km: number | null;
  fixed_due_date: string | null;
  lead_days: number;
  last_completed_on: string | null;
  next_due_date: string | null;
  is_active: number;
}

async function recalculateScheduleFromLedger(
  db: SQLiteDatabase,
  scheduleId: string
): Promise<void> {
  const schedule = await db.getFirstAsync<ScheduleRecalcRow>(
    `SELECT s.id, s.asset_id, a.name AS asset_name, a.purchase_date, a.current_odometer_km,
            s.title, s.schedule_kind, s.interval_months, s.interval_km, s.fixed_due_date,
            s.lead_days, s.last_completed_on, s.next_due_date, s.is_active
     FROM maintenance_schedules s
     JOIN assets a ON a.id = s.asset_id
     WHERE s.id = ?`,
    [scheduleId]
  );

  if (!schedule) return;

  const latestLinked = await db.getFirstAsync<{
    expense_date: string;
    odometer_km: number | null;
  }>(
    `SELECT expense_date, odometer_km
     FROM expenses
     WHERE schedule_id = ?
     ORDER BY expense_date DESC, created_at DESC
     LIMIT 1`,
    [scheduleId]
  );

  const effectiveDate =
    latestLinked?.expense_date ??
    (schedule.schedule_kind === 'fixed_date' ? null : schedule.purchase_date);

  const nextDueDate = computeNextDueDate(
    {
      id: schedule.id,
      assetId: schedule.asset_id,
      assetName: schedule.asset_name,
      title: schedule.title,
      scheduleKind: schedule.schedule_kind,
      intervalMonths: schedule.interval_months,
      intervalKm: schedule.interval_km,
      fixedDueDate: schedule.fixed_due_date,
      leadDays: schedule.lead_days,
      lastCompletedOn: effectiveDate,
      nextDueDate: schedule.schedule_kind === 'fixed_date' ? schedule.fixed_due_date : null,
      isActive: Boolean(schedule.is_active),
    },
    effectiveDate
  );

  const lastOdo = latestLinked?.odometer_km ?? null;
  const baseKm = lastOdo ?? schedule.current_odometer_km ?? null;
  const nextDueKm =
    schedule.interval_km != null && baseKm != null
      ? baseKm + schedule.interval_km
      : null;

  const nowIso = new Date().toISOString();
  await db.runAsync(
    `UPDATE maintenance_schedules
     SET last_completed_on = ?,
         last_odometer_km = ?,
         next_due_date = ?,
         next_due_km = ?,
         snoozed_until = NULL,
         updated_at = ?
     WHERE id = ?`,
    [effectiveDate, lastOdo, nextDueDate, nextDueKm, nowIso, schedule.id]
  );
  await enqueueSyncOutbox(db, 'schedules', schedule.id, 'upsert', nowIso);
}

export interface ListExpensesFilters {
  assetOnly?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ExpenseListItem {
  id: string;
  amount_minor: number;
  expense_date: string;
  expense_type: string;
  payment_method: string | null;
  notes: string | null;
  category_name: string | null;
  asset_name: string | null;
}

export interface CategorySpendRow {
  category_name: string | null;
  total_minor: number;
}

export async function listExpenses(
  filters: ListExpensesFilters = {}
): Promise<ExpenseListItem[]> {
  const db = await getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (filters.assetOnly) {
    conditions.push('e.asset_id IS NOT NULL');
  }
  const trimmedSearch = filters.search?.trim();
  if (trimmedSearch) {
    const pattern = `%${trimmedSearch}%`;
    conditions.push(
      '(LOWER(COALESCE(e.notes, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(c.name, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(a.name, \'\')) LIKE LOWER(?))'
    );
    params.push(pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(200, filters.limit ?? 25));
  const offset = Math.max(0, filters.offset ?? 0);
  params.push(limit, offset);

  return db.getAllAsync<ExpenseListItem>(
    `SELECT
       e.id,
       e.amount_minor,
       e.expense_date,
       e.expense_type,
       e.payment_method,
       e.notes,
       c.name AS category_name,
       a.name AS asset_name
     FROM expenses e
     LEFT JOIN categories c ON c.id = e.category_id
     LEFT JOIN assets a ON a.id = e.asset_id
     ${whereClause}
     ORDER BY e.expense_date DESC, e.created_at DESC
     LIMIT ? OFFSET ?`,
    params
  );
}

export async function getMonthlyCategorySpend(
  yearMonth: string
): Promise<CategorySpendRow[]> {
  const db = await getDb();
  return db.getAllAsync<CategorySpendRow>(
    `SELECT c.name AS category_name, COALESCE(SUM(e.amount_minor), 0) AS total_minor
     FROM expenses e
     LEFT JOIN categories c ON c.id = e.category_id
     WHERE e.expense_date LIKE ? || '%'
     GROUP BY e.category_id, c.name
     ORDER BY total_minor DESC`,
    [yearMonth]
  );
}

export async function getExpenseById(
  expenseId: string
): Promise<EditableExpenseRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<EditableExpenseRecord>(
    `SELECT e.id, e.category_id, e.asset_id, e.schedule_id, e.amount_minor,
            e.expense_date, e.expense_type, e.payment_method, e.odometer_km,
            e.fuel_liters_ml, e.merchant_name, e.notes,
            ea.id AS attachment_id, ea.local_uri AS attachment_uri
     FROM expenses e
     LEFT JOIN expense_attachments ea ON ea.expense_id = e.id
     WHERE e.id = ?
     ORDER BY ea.created_at DESC
     LIMIT 1`,
    [expenseId]
  );
  return row ?? null;
}

function validateExpenseInput(input: SaveExpenseInput): void {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('amountMinor must be a positive integer (paise).');
  }
  if (!isValidIsoDate(input.expenseDate)) {
    throw new Error('expenseDate must be a valid local YYYY-MM-DD calendar date.');
  }
}

export async function createExpenseWithAssetSync(
  input: SaveExpenseInput
): Promise<void> {
  validateExpenseInput(input);
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO expenses (
        id, category_id, asset_id, schedule_id, amount_minor, expense_date,
        expense_type, payment_method, odometer_km, fuel_liters_ml, merchant_name, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.categoryId,
        input.assetId,
        input.scheduleId,
        input.amountMinor,
        input.expenseDate,
        input.expenseType,
        input.paymentMethod ?? null,
        input.odometerKm ?? null,
        input.fuelLitersMl ?? null,
        input.merchantName ?? null,
        input.notes ?? null,
        nowIso,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'expenses', input.id, 'upsert', nowIso);

    if (input.split) {
      await createSplitForExpenseInTx(
        db,
        {
          expenseId: input.id,
          groupId: input.split.groupId ?? null,
          payerUid: input.split.payerUid ?? null,
          title: input.split.title,
          totalAmountMinor: input.amountMinor,
          participants: input.split.participants,
        },
        nowIso
      );
    }

    if (input.assetId && input.odometerKm != null) {
      if (input.allowLowerOdometer) {
        await db.runAsync(
          `UPDATE assets SET current_odometer_km = ?, updated_at = ? WHERE id = ?`,
          [input.odometerKm, nowIso, input.assetId]
        );
      } else {
        await db.runAsync(
          `UPDATE assets
           SET current_odometer_km = MAX(COALESCE(current_odometer_km, 0), ?),
               updated_at = ?
           WHERE id = ?`,
          [input.odometerKm, nowIso, input.assetId]
        );
      }
      await enqueueSyncOutbox(db, 'assets', input.assetId, 'upsert', nowIso);
    }

    if (input.scheduleId) {
      const schedule = await db.getFirstAsync<ScheduleRecalcRow>(
        `SELECT s.id, s.asset_id, a.name AS asset_name, a.purchase_date, a.current_odometer_km,
                s.title, s.schedule_kind, s.interval_months, s.interval_km, s.fixed_due_date,
                s.lead_days, s.last_completed_on, s.next_due_date, s.is_active
         FROM maintenance_schedules s
         JOIN assets a ON a.id = s.asset_id
         WHERE s.id = ?`,
        [input.scheduleId]
      );

      if (schedule) {
        const isNewerOrFirst =
          !schedule.last_completed_on ||
          input.expenseDate >= schedule.last_completed_on;

        if (isNewerOrFirst) {
          const updatedNextDueDate = computeNextDueDate(
            {
              id: schedule.id,
              assetId: schedule.asset_id,
              assetName: schedule.asset_name,
              title: schedule.title,
              scheduleKind: schedule.schedule_kind,
              intervalMonths: schedule.interval_months,
              intervalKm: schedule.interval_km,
              fixedDueDate: schedule.fixed_due_date,
              leadDays: schedule.lead_days,
              lastCompletedOn: input.expenseDate,
              nextDueDate: schedule.next_due_date,
              isActive: Boolean(schedule.is_active),
            },
            input.expenseDate
          );

          const baseKm = input.odometerKm ?? schedule.current_odometer_km ?? null;
          const updatedNextDueKm =
            schedule.interval_km != null && baseKm != null
              ? baseKm + schedule.interval_km
              : null;

          await db.runAsync(
            `UPDATE maintenance_schedules
             SET last_completed_on = ?,
                 last_odometer_km = COALESCE(?, last_odometer_km),
                 next_due_date = ?,
                 next_due_km = ?,
                 snoozed_until = NULL,
                 updated_at = ?
             WHERE id = ?`,
            [
              input.expenseDate,
              input.odometerKm ?? null,
              updatedNextDueDate,
              updatedNextDueKm,
              nowIso,
              schedule.id,
            ]
          );
          await enqueueSyncOutbox(db, 'schedules', schedule.id, 'upsert', nowIso);
        }
      }
    }
  });

  if (input.scheduleId) {
    await syncScheduleNotificationsById(input.scheduleId, {
      triggerOdometerAlert: true,
    });
  } else if (input.assetId && input.odometerKm != null) {
    // Odometer updates on fuel/repairs may push an odometer-tracked schedule within 500 km.
    const assetSchedules = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM maintenance_schedules
       WHERE asset_id = ? AND is_active = 1 AND next_due_km IS NOT NULL`,
      [input.assetId]
    );
    for (const s of assetSchedules) {
      await syncScheduleNotificationsById(s.id, { triggerOdometerAlert: true });
    }
  }
  scheduleBackgroundSync();
}

export async function updateExpenseWithScheduleRecalc(
  input: SaveExpenseInput
): Promise<void> {
  validateExpenseInput(input);
  const db = await getDb();
  const affectedScheduleIds = new Set<string>();
  let previousAssetId: string | null = null;

  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<{
      asset_id: string | null;
      schedule_id: string | null;
    }>(`SELECT asset_id, schedule_id FROM expenses WHERE id = ?`, [input.id]);

    if (!existing) {
      throw new Error('Expense record not found.');
    }

    previousAssetId = existing.asset_id;
    if (existing.schedule_id) affectedScheduleIds.add(existing.schedule_id);
    if (input.scheduleId) affectedScheduleIds.add(input.scheduleId);

    await db.runAsync(
      `UPDATE expenses
       SET category_id = ?,
           asset_id = ?,
           schedule_id = ?,
           amount_minor = ?,
           expense_date = ?,
           expense_type = ?,
           payment_method = ?,
           odometer_km = ?,
           fuel_liters_ml = ?,
           merchant_name = ?,
           notes = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        input.categoryId,
        input.assetId,
        input.scheduleId,
        input.amountMinor,
        input.expenseDate,
        input.expenseType,
        input.paymentMethod ?? null,
        input.odometerKm ?? null,
        input.fuelLitersMl ?? null,
        input.merchantName ?? null,
        input.notes ?? null,
        nowIso,
        input.id,
      ]
    );
    await enqueueSyncOutbox(db, 'expenses', input.id, 'upsert', nowIso);

    await syncSplitTotalForExpenseEdit(db, input.id, input.amountMinor, nowIso);

    if (input.assetId && input.odometerKm != null) {
      if (input.allowLowerOdometer) {
        await db.runAsync(
          `UPDATE assets SET current_odometer_km = ?, updated_at = ? WHERE id = ?`,
          [input.odometerKm, nowIso, input.assetId]
        );
      } else {
        await db.runAsync(
          `UPDATE assets
           SET current_odometer_km = MAX(COALESCE(current_odometer_km, 0), ?),
               updated_at = ?
           WHERE id = ?`,
          [input.odometerKm, nowIso, input.assetId]
        );
      }
      await enqueueSyncOutbox(db, 'assets', input.assetId, 'upsert', nowIso);
    }

    for (const scheduleId of affectedScheduleIds) {
      await recalculateScheduleFromLedger(db, scheduleId);
    }
  });

  for (const scheduleId of affectedScheduleIds) {
    await syncScheduleNotificationsById(scheduleId, { triggerOdometerAlert: true });
  }

  const assetToSync = input.assetId ?? previousAssetId;
  if (assetToSync && input.odometerKm != null) {
    const odoSchedules = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM maintenance_schedules
       WHERE asset_id = ? AND is_active = 1 AND next_due_km IS NOT NULL`,
      [assetToSync]
    );
    for (const s of odoSchedules) {
      if (!affectedScheduleIds.has(s.id)) {
        await syncScheduleNotificationsById(s.id, { triggerOdometerAlert: true });
      }
    }
  }
  scheduleBackgroundSync();
}

export async function deleteExpenseWithScheduleRecalc(
  expenseId: string
): Promise<void> {
  const db = await getDb();
  let scheduleId: string | null = null;
  let attachmentUris: string[] = [];
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<{
      id: string;
      schedule_id: string | null;
    }>(`SELECT id, schedule_id FROM expenses WHERE id = ?`, [expenseId]);

    if (!existing) return;
    scheduleId = existing.schedule_id;

    const attachments = await db.getAllAsync<{ local_uri: string }>(
      `SELECT local_uri FROM expense_attachments WHERE expense_id = ?`,
      [expenseId]
    );
    attachmentUris = attachments.map((a) => a.local_uri);

    await deleteSplitLinkedRepaymentsForExpense(db, expenseId, nowIso);

    await db.runAsync(`DELETE FROM expenses WHERE id = ?`, [expenseId]);
    await enqueueSyncOutbox(db, 'expenses', expenseId, 'delete', nowIso);

    if (scheduleId) {
      await recalculateScheduleFromLedger(db, scheduleId);
    }
  });

  for (const uri of attachmentUris) {
    deleteLocalReceiptFile(uri);
  }

  if (scheduleId) {
    await syncScheduleNotificationsById(scheduleId);
  }
  scheduleBackgroundSync();
}

export async function getFuelExpensesForAsset(assetId: string): Promise<
  {
    id: string;
    expense_date: string;
    amount_minor: number;
    odometer_km: number | null;
    fuel_liters_ml: number | null;
  }[]
> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT id, expense_date, amount_minor, odometer_km, fuel_liters_ml
     FROM expenses
     WHERE asset_id = ? AND expense_type = 'fuel'
     ORDER BY expense_date DESC, created_at DESC`,
    [assetId]
  );
}
