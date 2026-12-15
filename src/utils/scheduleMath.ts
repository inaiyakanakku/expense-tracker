import { MaintenanceScheduleRecord } from '../types/models';
import { addDaysToDateStr, addMonthsClamped, isValidIsoDate, parseLocalDate } from './dates';

/**
 * Computes the next due date (YYYY-MM-DD) for a maintenance schedule given an optional completion date.
 * - `fixed_date`: returns `fixedDueDate` unchanged.
 * - `recurring_time`: adds `intervalMonths` to `completedDateStr ?? lastCompletedOn` with month-end clamping.
 * - `recurring_odometer`: preserves existing `nextDueDate` (if any).
 */
export function computeNextDueDate(
  schedule: MaintenanceScheduleRecord,
  completedDateStr?: string | null
): string | null {
  if (schedule.scheduleKind === 'fixed_date') {
    return schedule.fixedDueDate ?? null;
  }

  if (schedule.scheduleKind === 'recurring_time' && schedule.intervalMonths) {
    const baseStr = completedDateStr ?? schedule.lastCompletedOn;
    if (!baseStr || !isValidIsoDate(baseStr)) return schedule.nextDueDate ?? null;
    return addMonthsClamped(baseStr, schedule.intervalMonths);
  }

  return schedule.nextDueDate ?? null;
}

/**
 * Resolves the target local trigger Date for a date-based schedule reminder.
 * Falls back to `nextDueDate` at 09:00 if the lead-day trigger has already passed while `nextDueDate` is still upcoming.
 */
export function resolveScheduleTriggerDate(
  schedule: Pick<MaintenanceScheduleRecord, 'nextDueDate' | 'leadDays' | 'snoozedUntil'>,
  now: Date = new Date()
): Date | null {
  if (!schedule.nextDueDate || !isValidIsoDate(schedule.nextDueDate)) return null;

  const defaultTriggerStr = addDaysToDateStr(
    schedule.nextDueDate,
    -Math.max(0, schedule.leadDays)
  );
  const effectiveTriggerStr =
    schedule.snoozedUntil &&
    isValidIsoDate(schedule.snoozedUntil) &&
    schedule.snoozedUntil > defaultTriggerStr
      ? schedule.snoozedUntil
      : defaultTriggerStr;

  const primaryTrigger = parseLocalDate(effectiveTriggerStr, 9, 0);
  if (primaryTrigger > now) {
    return primaryTrigger;
  }

  // If lead window passed without a snooze override, still fire on the due date itself if in the future.
  if (!schedule.snoozedUntil || schedule.snoozedUntil <= defaultTriggerStr) {
    const dueDayTrigger = parseLocalDate(schedule.nextDueDate, 9, 0);
    if (dueDayTrigger > now) {
      return dueDayTrigger;
    }
  }

  return null;
}
