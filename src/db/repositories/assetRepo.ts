import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { ScheduleKind } from '../../types/models';
import { computeNextDueDate } from '../../services/notifications';
import { scheduleBackgroundSync } from '../../services/syncService';
import { getLocalDatePlusDays, getLocalDateStr } from '../../utils/dates';
import { syncScheduleNotificationsById } from './scheduleRepo';

export async function getMonthlySpendSummary(yearMonth: string) {
  const db = await getDb();
  return db.getFirstAsync<{
    total_minor: number;
    asset_minor: number;
    general_minor: number;
  }>(
    `SELECT
       COALESCE(SUM(amount_minor), 0) AS total_minor,
       COALESCE(SUM(CASE WHEN asset_id IS NOT NULL THEN amount_minor ELSE 0 END), 0) AS asset_minor,
       COALESCE(SUM(CASE WHEN asset_id IS NULL THEN amount_minor ELSE 0 END), 0) AS general_minor
     FROM expenses
     WHERE expense_date LIKE ? || '%'`,
    [yearMonth]
  );
}

export async function getAssetsWithOwnershipStats() {
  const db = await getDb();
  return db.getAllAsync<{
    id: string;
    name: string;
    asset_type: string;
    purchase_price_minor: number;
    warranty_expires_on: string | null;
    routine_service_minor: number;
    repair_minor: number;
    fuel_minor: number;
    total_running_minor: number;
    next_due_date: string | null;
  }>(
    `SELECT
       a.id,
       a.name,
       a.asset_type,
       a.purchase_price_minor,
       a.warranty_expires_on,
       COALESCE(SUM(CASE WHEN e.expense_type = 'routine_service' THEN e.amount_minor ELSE 0 END), 0) AS routine_service_minor,
       COALESCE(SUM(CASE WHEN e.expense_type = 'repair' THEN e.amount_minor ELSE 0 END), 0) AS repair_minor,
       COALESCE(SUM(CASE WHEN e.expense_type = 'fuel' THEN e.amount_minor ELSE 0 END), 0) AS fuel_minor,
       COALESCE(SUM(e.amount_minor), 0) AS total_running_minor,
       (
         SELECT MIN(ms.next_due_date)
         FROM maintenance_schedules ms
         WHERE ms.asset_id = a.id AND ms.is_active = 1 AND ms.next_due_date IS NOT NULL
       ) AS next_due_date
     FROM assets a
     LEFT JOIN expenses e ON e.asset_id = a.id
     WHERE a.is_archived = 0
     GROUP BY a.id
     ORDER BY next_due_date IS NULL, next_due_date ASC, a.created_at DESC`
  );
}

export async function getDueSoonSchedules(
  cutoffDateStr: string,
  kmBuffer = 500,
  todayStr: string = getLocalDateStr()
) {
  const db = await getDb();
  return db.getAllAsync<{
    schedule_id: string;
    title: string;
    next_due_date: string | null;
    next_due_km: number | null;
    snoozed_until: string | null;
    asset_id: string;
    asset_name: string;
    asset_type: string;
    current_odometer_km: number | null;
  }>(
    `SELECT
       ms.id AS schedule_id,
       ms.title,
       ms.next_due_date,
       ms.next_due_km,
       ms.snoozed_until,
       a.id AS asset_id,
       a.name AS asset_name,
       a.asset_type,
       a.current_odometer_km
     FROM maintenance_schedules ms
     JOIN assets a ON a.id = ms.asset_id
     WHERE ms.is_active = 1
       AND a.is_archived = 0
       AND (ms.snoozed_until IS NULL OR ms.snoozed_until <= ?)
       AND (
         (ms.next_due_date IS NOT NULL AND ms.next_due_date <= ?)
         OR (
           ms.next_due_km IS NOT NULL
           AND a.current_odometer_km IS NOT NULL
           AND (ms.next_due_km - a.current_odometer_km) <= ?
         )
       )
     ORDER BY ms.next_due_date IS NULL, ms.next_due_date ASC`,
    [todayStr, cutoffDateStr, kmBuffer]
  );
}

export interface CreateCustomScheduleInput {
  assetId: string;
  title: string;
  scheduleKind: ScheduleKind;
  intervalMonths?: number | null;
  intervalKm?: number | null;
  fixedDueDate?: string | null;
  leadDays?: number;
  lastCompletedOn?: string | null;
}

export async function createCustomSchedule(
  input: CreateCustomScheduleInput
): Promise<string> {
  const db = await getDb();
  const asset = await db.getFirstAsync<{
    id: string;
    name: string;
    purchase_date: string | null;
    current_odometer_km: number | null;
  }>(
    `SELECT id, name, purchase_date, current_odometer_km FROM assets WHERE id = ?`,
    [input.assetId]
  );

  if (!asset) {
    throw new Error('Asset not found.');
  }

  const scheduleId = Crypto.randomUUID();
  const leadDays = input.leadDays ?? 15;
  const baselineDate =
    input.lastCompletedOn ?? asset.purchase_date ?? getLocalDateStr();
  const nowIso = new Date().toISOString();

  const nextDueDate = computeNextDueDate(
    {
      id: scheduleId,
      assetId: asset.id,
      assetName: asset.name,
      title: input.title.trim(),
      scheduleKind: input.scheduleKind,
      intervalMonths: input.intervalMonths ?? null,
      intervalKm: input.intervalKm ?? null,
      fixedDueDate: input.fixedDueDate ?? null,
      leadDays,
      lastCompletedOn:
        input.scheduleKind === 'fixed_date' ? null : baselineDate,
      isActive: true,
    },
    input.scheduleKind === 'fixed_date' ? null : baselineDate
  );

  const nextDueKm =
    input.intervalKm != null && asset.current_odometer_km != null
      ? asset.current_odometer_km + input.intervalKm
      : input.intervalKm ?? null;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO maintenance_schedules (
        id, asset_id, title, schedule_kind, interval_months, interval_km,
        fixed_due_date, lead_days, last_completed_on, last_odometer_km,
        next_due_date, next_due_km, notification_ids_json, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, ?)`,
      [
        scheduleId,
        asset.id,
        input.title.trim(),
        input.scheduleKind,
        input.intervalMonths ?? null,
        input.intervalKm ?? null,
        input.fixedDueDate ?? null,
        leadDays,
        input.scheduleKind === 'fixed_date' ? null : baselineDate,
        asset.current_odometer_km ?? null,
        nextDueDate,
        nextDueKm,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
  });

  await syncScheduleNotificationsById(scheduleId, { triggerOdometerAlert: true });
  scheduleBackgroundSync();
  return scheduleId;
}

export async function snoozeScheduleByDays(
  scheduleId: string,
  days = 7
): Promise<string> {
  const db = await getDb();
  const snoozeTo = getLocalDatePlusDays(days);
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE maintenance_schedules SET snoozed_until = ?, updated_at = ? WHERE id = ?`,
      [snoozeTo, nowIso, scheduleId]
    );
    await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
  });

  await syncScheduleNotificationsById(scheduleId);
  scheduleBackgroundSync();
  return snoozeTo;
}
