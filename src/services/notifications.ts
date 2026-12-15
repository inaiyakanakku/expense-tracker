import * as Notifications from 'expo-notifications';
import { MaintenanceScheduleRecord, ScheduleKind } from '../types/models';
import { computeNextDueDate, resolveScheduleTriggerDate } from '../utils/scheduleMath';

export type { MaintenanceScheduleRecord, ScheduleKind };
export { computeNextDueDate, resolveScheduleTriggerDate };

export interface NotificationStore {
  getNotificationIdsForSchedule(scheduleId: string): Promise<string[]>;
  saveNotificationIdsForSchedule(scheduleId: string, ids: string[]): Promise<void>;
  clearNotificationIdsForSchedule(scheduleId: string): Promise<void>;
}

export interface ReconcileOptions {
  /**
   * When true, fires an immediate (+60s) odometer proximity reminder if within 500 km.
   * Keep false during background AppState sweeps to avoid re-notifying on every resume.
   */
  triggerOdometerAlert?: boolean;
}

export async function reconcileNotificationsForSchedule(
  schedule: MaintenanceScheduleRecord,
  store: NotificationStore,
  options: ReconcileOptions = {}
): Promise<void> {
  const existingIds = await store.getNotificationIdsForSchedule(schedule.id);

  // Inspect pending OS notifications so background sweeps do not cancel & re-fire odometer alerts.
  let preservedOdometerIds: string[] = [];
  if (!options.triggerOdometerAlert && existingIds.length > 0) {
    try {
      const pending = await Notifications.getAllScheduledNotificationsAsync();
      const pendingById = new Map(pending.map((req) => [req.identifier, req]));
      preservedOdometerIds = existingIds.filter((id) => {
        const req = pendingById.get(id);
        const data = req?.content?.data as { type?: string } | undefined;
        return data?.type === 'odometer_due';
      });
    } catch {
      preservedOdometerIds = [];
    }
  }

  const idsToCancel = existingIds.filter((id) => !preservedOdometerIds.includes(id));
  await Promise.all(
    idsToCancel.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {}))
  );
  await store.clearNotificationIdsForSchedule(schedule.id);

  if (!schedule.isActive) {
    await Promise.all(
      preservedOdometerIds.map((id) =>
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
    return;
  }

  const now = new Date();
  const scheduledIds: string[] = [...preservedOdometerIds];

  const triggerDate = resolveScheduleTriggerDate(schedule, now);
  if (triggerDate && schedule.nextDueDate) {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `${schedule.assetName}: ${schedule.title}`,
        body: `Due on ${schedule.nextDueDate}. Tap to log service or expense.`,
        data: {
          scheduleId: schedule.id,
          assetId: schedule.assetId,
          type: 'maintenance_due',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
      },
    });
    scheduledIds.push(id);
  }

  if (
    schedule.nextDueKm != null &&
    schedule.currentOdometerKm != null &&
    schedule.currentOdometerKm < schedule.nextDueKm
  ) {
    const kmRemaining = schedule.nextDueKm - schedule.currentOdometerKm;
    const shouldScheduleOdometer =
      kmRemaining <= 500 &&
      (options.triggerOdometerAlert || preservedOdometerIds.length === 0);

    if (shouldScheduleOdometer) {
      const soonTrigger = new Date(now.getTime() + 60 * 1000);
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: `${schedule.assetName}: ${schedule.title} approaching`,
          body: `${kmRemaining} km left before ${schedule.nextDueKm.toLocaleString()} km target.`,
          data: {
            scheduleId: schedule.id,
            assetId: schedule.assetId,
            type: 'odometer_due',
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: soonTrigger,
        },
      });
      scheduledIds.push(id);
    }
  } else if (preservedOdometerIds.length > 0) {
    // Odometer target passed or cleared; cancel preserved odometer notifications.
    await Promise.all(
      preservedOdometerIds.map((id) =>
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
    const filtered = scheduledIds.filter((id) => !preservedOdometerIds.includes(id));
    if (filtered.length > 0) {
      await store.saveNotificationIdsForSchedule(schedule.id, filtered);
    }
    return;
  }

  if (scheduledIds.length > 0) {
    await store.saveNotificationIdsForSchedule(schedule.id, scheduledIds);
  }
}
