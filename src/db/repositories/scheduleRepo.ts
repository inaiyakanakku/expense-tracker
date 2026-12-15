import { getDb } from '../client';
import {
  NotificationStore,
  ReconcileOptions,
  reconcileNotificationsForSchedule,
} from '../../services/notifications';
import { ScheduleKind } from '../../types/models';

interface ScheduleJoinRow {
  id: string;
  asset_id: string;
  asset_name: string;
  title: string;
  schedule_kind: ScheduleKind;
  interval_months: number | null;
  interval_km: number | null;
  fixed_due_date: string | null;
  lead_days: number;
  last_completed_on: string | null;
  last_odometer_km: number | null;
  next_due_date: string | null;
  next_due_km: number | null;
  current_odometer_km: number | null;
  snoozed_until: string | null;
  is_active: number;
  is_archived: number;
}

export interface ActiveScheduleOption {
  id: string;
  asset_id: string;
  title: string;
  next_due_date: string | null;
  next_due_km: number | null;
}

export async function listActiveSchedules(): Promise<ActiveScheduleOption[]> {
  const db = await getDb();
  return db.getAllAsync<ActiveScheduleOption>(
    `SELECT ms.id, ms.asset_id, ms.title, ms.next_due_date, ms.next_due_km
     FROM maintenance_schedules ms
     JOIN assets a ON a.id = ms.asset_id
     WHERE ms.is_active = 1 AND a.is_archived = 0
     ORDER BY ms.next_due_date IS NULL, ms.next_due_date ASC`
  );
}

export const sqliteNotificationStore: NotificationStore = {
  async getNotificationIdsForSchedule(scheduleId) {
    const db = await getDb();
    const row = await db.getFirstAsync<{ notification_ids_json: string }>(
      `SELECT notification_ids_json FROM maintenance_schedules WHERE id = ?`,
      [scheduleId]
    );
    if (!row?.notification_ids_json) return [];
    try {
      const parsed = JSON.parse(row.notification_ids_json);
      return Array.isArray(parsed) ? (parsed as string[]) : [];
    } catch {
      return [];
    }
  },

  async saveNotificationIdsForSchedule(scheduleId, ids) {
    const db = await getDb();
    await db.runAsync(
      `UPDATE maintenance_schedules SET notification_ids_json = ? WHERE id = ?`,
      [JSON.stringify(ids), scheduleId]
    );
  },

  async clearNotificationIdsForSchedule(scheduleId) {
    const db = await getDb();
    await db.runAsync(
      `UPDATE maintenance_schedules SET notification_ids_json = '[]' WHERE id = ?`,
      [scheduleId]
    );
  },
};

export async function syncScheduleNotificationsById(
  scheduleId: string,
  options: ReconcileOptions = {}
): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<ScheduleJoinRow>(
    `SELECT s.*, a.name AS asset_name, a.current_odometer_km, a.is_archived
     FROM maintenance_schedules s
     JOIN assets a ON a.id = s.asset_id
     WHERE s.id = ?`,
    [scheduleId]
  );
  if (!row) return;

  await reconcileNotificationsForSchedule(
    {
      id: row.id,
      assetId: row.asset_id,
      assetName: row.asset_name,
      title: row.title,
      scheduleKind: row.schedule_kind,
      intervalMonths: row.interval_months,
      intervalKm: row.interval_km,
      fixedDueDate: row.fixed_due_date,
      leadDays: row.lead_days,
      lastCompletedOn: row.last_completed_on,
      lastOdometerKm: row.last_odometer_km,
      nextDueDate: row.next_due_date,
      nextDueKm: row.next_due_km,
      currentOdometerKm: row.current_odometer_km,
      snoozedUntil: row.snoozed_until,
      isActive: Boolean(row.is_active) && !Boolean(row.is_archived),
    },
    sqliteNotificationStore,
    options
  );
}

export async function syncAllActiveAssetSchedules(
  assetId: string,
  options: ReconcileOptions = {}
): Promise<void> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM maintenance_schedules WHERE asset_id = ? AND is_active = 1`,
    [assetId]
  );
  for (const row of rows) {
    await syncScheduleNotificationsById(row.id, options);
  }
}
