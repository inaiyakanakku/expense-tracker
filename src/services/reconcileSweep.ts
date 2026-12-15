import { Platform } from 'react-native';
import {
  AndroidImportance,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { getDb } from '../db/client';
import { syncScheduleNotificationsById } from '../db/repositories/scheduleRepo';
import { getLocalDatePlusDays } from '../utils/dates';

export async function ensureNotificationChannelAndPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }

  if (Platform.OS === 'android') {
    await setNotificationChannelAsync('maintenance-reminders', {
      name: 'Service & Renewal Reminders',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const existing = await getPermissionsAsync();
  if (existing.granted) return true;

  const requested = await requestPermissionsAsync();
  return requested.granted;
}

export async function reconcileUpcomingSchedulesSweep(horizonDays = 90): Promise<void> {
  const granted = await ensureNotificationChannelAndPermissions();
  if (!granted) return;

  const db = await getDb();
  const cutoffDateStr = getLocalDatePlusDays(horizonDays);

  const schedules = await db.getAllAsync<{ id: string }>(
    `SELECT ms.id
     FROM maintenance_schedules ms
     JOIN assets a ON a.id = ms.asset_id
     WHERE ms.is_active = 1
       AND a.is_archived = 0
       AND (
         (ms.next_due_date IS NOT NULL AND ms.next_due_date <= ?)
         OR ms.next_due_km IS NOT NULL
       )`,
    [cutoffDateStr]
  );

  for (const row of schedules) {
    await syncScheduleNotificationsById(row.id);
  }
}

export async function reconcileAllActiveSchedulesSweep(): Promise<void> {
  const granted = await ensureNotificationChannelAndPermissions();
  if (!granted) return;

  const db = await getDb();
  const schedules = await db.getAllAsync<{ id: string }>(
    `SELECT ms.id
     FROM maintenance_schedules ms
     JOIN assets a ON a.id = ms.asset_id
     WHERE ms.is_active = 1 AND a.is_archived = 0`
  );

  for (const row of schedules) {
    await syncScheduleNotificationsById(row.id);
  }
}
