import * as Notifications from 'expo-notifications';
import {
  NotificationStore,
  reconcileNotificationsForSchedule,
} from '../services/notifications';
import { MaintenanceScheduleRecord } from '../types/models';
import { getLocalDatePlusDays } from '../utils/dates';

function createMemoryStore(initial: Record<string, string[]> = {}): NotificationStore {
  const map = new Map<string, string[]>(Object.entries(initial));
  return {
    async getNotificationIdsForSchedule(id) {
      return map.get(id) ?? [];
    },
    async saveNotificationIdsForSchedule(id, ids) {
      map.set(id, ids);
    },
    async clearNotificationIdsForSchedule(id) {
      map.delete(id);
    },
  };
}

describe('reconcileNotificationsForSchedule', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('cancels existing notification IDs before scheduling a new date notification', async () => {
    const store = createMemoryStore({ s1: ['old-1', 'old-2'] });
    const futureDue = getLocalDatePlusDays(30);

    const schedule: MaintenanceScheduleRecord = {
      id: 's1',
      assetId: 'a1',
      assetName: 'Activa 6G',
      title: 'Engine Oil Change',
      scheduleKind: 'recurring_time',
      intervalMonths: 4,
      leadDays: 10,
      nextDueDate: futureDue,
      isActive: true,
    };

    await reconcileNotificationsForSchedule(schedule, store);

    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('old-1');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('old-2');
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(await store.getNotificationIdsForSchedule('s1')).toEqual(['notif-id-1']);
  });

  it('triggers odometer proximity alert when within 500 km and avoids background sweep spam', async () => {
    const store = createMemoryStore({ s2: ['odo-existing'] });
    (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue([
      {
        identifier: 'odo-existing',
        content: { data: { type: 'odometer_due' } },
      },
    ]);

    const schedule: MaintenanceScheduleRecord = {
      id: 's2',
      assetId: 'a2',
      assetName: 'City Car',
      title: 'Wheel Alignment',
      scheduleKind: 'recurring_odometer',
      intervalKm: 5000,
      leadDays: 10,
      nextDueKm: 15000,
      currentOdometerKm: 14700,
      isActive: true,
    };

    // Background sweep (triggerOdometerAlert = false) preserves existing odometer_due ID
    await reconcileNotificationsForSchedule(schedule, store, {
      triggerOdometerAlert: false,
    });
    expect(Notifications.cancelScheduledNotificationAsync).not.toHaveBeenCalledWith(
      'odo-existing'
    );
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    // Explicit save (triggerOdometerAlert = true) cancels & schedules fresh odometer alert
    await reconcileNotificationsForSchedule(schedule, store, {
      triggerOdometerAlert: true,
    });
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'odo-existing'
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});
