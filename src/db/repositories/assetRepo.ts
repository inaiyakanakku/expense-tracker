import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { ScheduleKind } from '../../types/models';
import { computeNextDueDate } from '../../services/notifications';
import { scheduleBackgroundSync } from '../../services/syncService';
import { getLocalDatePlusDays, getLocalDateStr, isValidIsoDate } from '../../utils/dates';
import { syncScheduleNotificationsById } from './scheduleRepo';

export interface ActiveAssetOption {
  id: string;
  name: string;
  asset_type: string;
  current_odometer_km: number | null;
}

export interface AssetDetailRow {
  id: string;
  name: string;
  asset_type: string;
  brand: string | null;
  model: string | null;
  identifier_code: string | null;
  purchase_date: string | null;
  purchase_price_minor: number;
  warranty_expires_on: string | null;
  current_odometer_km: number | null;
  service_vendor_name: string | null;
  service_vendor_phone: string | null;
  is_archived: number;
}

export interface AssetScheduleRow {
  id: string;
  title: string;
  schedule_kind: ScheduleKind;
  interval_months: number | null;
  interval_km: number | null;
  last_completed_on: string | null;
  next_due_date: string | null;
  next_due_km: number | null;
  snoozed_until: string | null;
  is_active: number;
}

export interface AssetTimelineExpenseRow {
  id: string;
  amount_minor: number;
  expense_date: string;
  expense_type: string;
  odometer_km: number | null;
  notes: string | null;
  category_name: string | null;
  attachment_uri: string | null;
}

export interface AssetDetailBundle {
  asset: AssetDetailRow | null;
  schedules: AssetScheduleRow[];
  history: AssetTimelineExpenseRow[];
}

export interface UpdateAssetInput {
  id: string;
  name: string;
  brand?: string | null;
  model?: string | null;
  identifierCode?: string | null;
  purchaseDate?: string | null;
  purchasePriceMinor: number;
  warrantyExpiresOn?: string | null;
  currentOdometerKm?: number | null;
  serviceVendorName?: string | null;
  serviceVendorPhone?: string | null;
}

export async function listActiveAssets(): Promise<ActiveAssetOption[]> {
  const db = await getDb();
  return db.getAllAsync<ActiveAssetOption>(
    `SELECT id, name, asset_type, current_odometer_km
     FROM assets
     WHERE is_archived = 0
     ORDER BY name ASC`
  );
}

export async function getAssetDetailBundle(assetId: string): Promise<AssetDetailBundle> {
  const db = await getDb();
  const [assetRow, schedRows, txRows] = await Promise.all([
    db.getFirstAsync<AssetDetailRow>(`SELECT * FROM assets WHERE id = ?`, [assetId]),
    db.getAllAsync<AssetScheduleRow>(
      `SELECT id, title, schedule_kind, interval_months, interval_km, last_completed_on,
              next_due_date, next_due_km, snoozed_until, is_active
       FROM maintenance_schedules
       WHERE asset_id = ? AND is_active = 1
       ORDER BY next_due_date IS NULL, next_due_date ASC`,
      [assetId]
    ),
    db.getAllAsync<AssetTimelineExpenseRow>(
      `SELECT
         e.id,
         e.amount_minor,
         e.expense_date,
         e.expense_type,
         e.odometer_km,
         e.notes,
         c.name AS category_name,
         (
           SELECT ea.local_uri
           FROM expense_attachments ea
           WHERE ea.expense_id = e.id
           ORDER BY ea.created_at DESC
           LIMIT 1
         ) AS attachment_uri
       FROM expenses e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.asset_id = ?
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      [assetId]
    ),
  ]);

  return {
    asset: assetRow ?? null,
    schedules: schedRows,
    history: txRows,
  };
}

export async function syncWarrantyScheduleForAsset(
  db: SQLiteDatabase,
  assetId: string,
  warrantyExpiresOn: string | null | undefined,
  nowIso: string
): Promise<string | null> {
  const existing = await db.getFirstAsync<{
    id: string;
    fixed_due_date: string | null;
    is_active: number;
  }>(
    `SELECT id, fixed_due_date, is_active
     FROM maintenance_schedules
     WHERE asset_id = ? AND schedule_kind = 'fixed_date' AND title = 'Warranty Expiry'
     LIMIT 1`,
    [assetId]
  );

  const validDate =
    warrantyExpiresOn && isValidIsoDate(warrantyExpiresOn) ? warrantyExpiresOn : null;

  if (validDate) {
    if (existing) {
      await db.runAsync(
        `UPDATE maintenance_schedules
         SET fixed_due_date = ?,
             next_due_date = ?,
             lead_days = 30,
             is_active = 1,
             snoozed_until = CASE WHEN fixed_due_date = ? THEN snoozed_until ELSE NULL END,
             updated_at = ?
         WHERE id = ?`,
        [validDate, validDate, validDate, nowIso, existing.id]
      );
      await enqueueSyncOutbox(db, 'schedules', existing.id, 'upsert', nowIso);
      return existing.id;
    }

    const scheduleId = Crypto.randomUUID();
    await db.runAsync(
      `INSERT INTO maintenance_schedules (
        id, asset_id, title, schedule_kind, fixed_due_date, lead_days,
        next_due_date, notification_ids_json, is_active, updated_at
      ) VALUES (?, ?, 'Warranty Expiry', 'fixed_date', ?, 30, ?, '[]', 1, ?)`,
      [scheduleId, assetId, validDate, validDate, nowIso]
    );
    await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
    return scheduleId;
  }

  if (existing && existing.is_active === 1) {
    await db.runAsync(
      `UPDATE maintenance_schedules
       SET is_active = 0, updated_at = ?
       WHERE id = ?`,
      [nowIso, existing.id]
    );
    await enqueueSyncOutbox(db, 'schedules', existing.id, 'upsert', nowIso);
    return existing.id;
  }

  return null;
}

export async function updateAssetDetails(input: UpdateAssetInput): Promise<void> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Asset name is required.');
  }
  if (!Number.isInteger(input.purchasePriceMinor) || input.purchasePriceMinor < 0) {
    throw new Error('purchasePriceMinor must be a non-negative integer.');
  }

  const db = await getDb();
  const nowIso = new Date().toISOString();
  let warrantyScheduleId: string | null = null;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE assets
       SET name = ?,
           brand = ?,
           model = ?,
           identifier_code = ?,
           purchase_date = ?,
           purchase_price_minor = ?,
           warranty_expires_on = ?,
           current_odometer_km = ?,
           service_vendor_name = ?,
           service_vendor_phone = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        trimmedName,
        input.brand ?? null,
        input.model ?? null,
        input.identifierCode ?? null,
        input.purchaseDate ?? null,
        input.purchasePriceMinor,
        input.warrantyExpiresOn ?? null,
        input.currentOdometerKm ?? null,
        input.serviceVendorName ?? null,
        input.serviceVendorPhone ?? null,
        nowIso,
        input.id,
      ]
    );
    await enqueueSyncOutbox(db, 'assets', input.id, 'upsert', nowIso);
    warrantyScheduleId = await syncWarrantyScheduleForAsset(
      db,
      input.id,
      input.warrantyExpiresOn ?? null,
      nowIso
    );
  });

  if (warrantyScheduleId) {
    await syncScheduleNotificationsById(warrantyScheduleId);
  }
  if (input.currentOdometerKm != null) {
    const odoSchedules = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM maintenance_schedules
       WHERE asset_id = ? AND is_active = 1 AND next_due_km IS NOT NULL`,
      [input.id]
    );
    for (const s of odoSchedules) {
      await syncScheduleNotificationsById(s.id, { triggerOdometerAlert: true });
    }
  }
  scheduleBackgroundSync();
}

export async function archiveAsset(assetId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  const activeSchedules = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM maintenance_schedules WHERE asset_id = ? AND is_active = 1`,
    [assetId]
  );

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE assets SET is_archived = 1, updated_at = ? WHERE id = ?`,
      [nowIso, assetId]
    );
    await enqueueSyncOutbox(db, 'assets', assetId, 'upsert', nowIso);

    await db.runAsync(
      `UPDATE maintenance_schedules SET is_active = 0, updated_at = ? WHERE asset_id = ?`,
      [nowIso, assetId]
    );
    for (const sched of activeSchedules) {
      await enqueueSyncOutbox(db, 'schedules', sched.id, 'upsert', nowIso);
    }
  });

  // Reconcile each schedule so OS notifications are cancelled cleanly (reconcile checks is_active / is_archived).
  for (const sched of activeSchedules) {
    await syncScheduleNotificationsById(sched.id);
  }
  scheduleBackgroundSync();
}

export async function deactivateSchedule(scheduleId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE maintenance_schedules SET is_active = 0, updated_at = ? WHERE id = ?`,
      [nowIso, scheduleId]
    );
    await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
  });

  await syncScheduleNotificationsById(scheduleId);
  scheduleBackgroundSync();
}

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

export async function markScheduleServiced(
  scheduleId: string,
  completedOn: string = getLocalDateStr(),
  odometerKm?: number | null
): Promise<void> {
  if (!isValidIsoDate(completedOn)) {
    throw new Error('completedOn must be a valid YYYY-MM-DD calendar date.');
  }
  if (odometerKm != null && (!Number.isInteger(odometerKm) || odometerKm < 0)) {
    throw new Error('odometerKm must be a non-negative integer.');
  }

  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    const schedule = await db.getFirstAsync<{
      id: string;
      asset_id: string;
      asset_name: string;
      current_odometer_km: number | null;
      title: string;
      schedule_kind: ScheduleKind;
      interval_months: number | null;
      interval_km: number | null;
      fixed_due_date: string | null;
      lead_days: number;
      last_completed_on: string | null;
      is_active: number;
    }>(
      `SELECT ms.id, ms.asset_id, a.name AS asset_name, a.current_odometer_km,
              ms.title, ms.schedule_kind, ms.interval_months, ms.interval_km,
              ms.fixed_due_date, ms.lead_days, ms.last_completed_on, ms.is_active
       FROM maintenance_schedules ms
       JOIN assets a ON a.id = ms.asset_id
       WHERE ms.id = ?`,
      [scheduleId]
    );

    if (!schedule) {
      throw new Error('Schedule not found.');
    }

    if (odometerKm != null) {
      await db.runAsync(
        `UPDATE assets
         SET current_odometer_km = MAX(COALESCE(current_odometer_km, 0), ?),
             updated_at = ?
         WHERE id = ?`,
        [odometerKm, nowIso, schedule.asset_id]
      );
      await enqueueSyncOutbox(db, 'assets', schedule.asset_id, 'upsert', nowIso);
    }

    const shouldAdvance =
      !schedule.last_completed_on || completedOn >= schedule.last_completed_on;

    if (shouldAdvance) {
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
          lastCompletedOn: completedOn,
          isActive: Boolean(schedule.is_active),
        },
        completedOn
      );

      const baseKm = odometerKm ?? schedule.current_odometer_km ?? null;
      const nextDueKm =
        schedule.interval_km != null && baseKm != null ? baseKm + schedule.interval_km : null;

      await db.runAsync(
        `UPDATE maintenance_schedules
         SET last_completed_on = ?,
             last_odometer_km = COALESCE(?, last_odometer_km),
             next_due_date = ?,
             next_due_km = COALESCE(?, next_due_km),
             snoozed_until = NULL,
             updated_at = ?
         WHERE id = ?`,
        [completedOn, odometerKm ?? null, nextDueDate, nextDueKm, nowIso, scheduleId]
      );
      await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
    }
  });

  await syncScheduleNotificationsById(scheduleId, { triggerOdometerAlert: true });
  scheduleBackgroundSync();
}
