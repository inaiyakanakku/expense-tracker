/**
 * Formats a Date object as a local calendar YYYY-MM-DD string (never UTC).
 */
export function getLocalDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a Date object as a local calendar YYYY-MM string.
 */
export function getLocalYearMonth(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Validates strict YYYY-MM-DD format and ensures the calendar date exists (e.g. rejects 2026-02-30).
 */
export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(year, month - 1, day, 12, 0, 0, 0);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

/**
 * Parses a local YYYY-MM-DD date string at the specified local hour and minute.
 */
export function parseLocalDate(dateStr: string, hour = 9, minute = 0): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

/**
 * Adds deltaDays to a local YYYY-MM-DD string (using noon to avoid DST edge shifts).
 */
export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const dt = parseLocalDate(dateStr, 12, 0);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateStr(dt);
}

/**
 * Returns local YYYY-MM-DD offset from today by `days`.
 */
export function getLocalDatePlusDays(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  return getLocalDateStr(dt);
}

/**
 * Adds `months` to a YYYY-MM-DD string, clamping day-of-month to the target month's last valid day.
 */
export function addMonthsClamped(dateStr: string, months: number): string {
  if (!isValidIsoDate(dateStr)) return dateStr;
  const [year, month, day] = dateStr.split('-').map(Number);
  const targetMonthIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;

  const lastDayOfMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(day, lastDayOfMonth);

  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(
    clampedDay
  ).padStart(2, '0')}`;
}
