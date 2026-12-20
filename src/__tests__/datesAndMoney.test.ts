import {
  addDaysToDateStr,
  addMonthsClamped,
  getDueStatus,
  getLocalDateStr,
  isValidIsoDate,
  parseLocalDate,
} from '../utils/dates';
import {
  formatInr,
  formatMoney,
  getActiveCurrencyCode,
  parseRupeesToMinor,
  setActiveCurrencyCode,
} from '../utils/money';
import { computeNextDueDate, resolveScheduleTriggerDate } from '../utils/scheduleMath';
import { ASSET_TEMPLATES } from '../constants/assetTemplates';

describe('dates, money, and schedule math', () => {
  it('clamps month-end dates to avoid Feb 30 and Apr 31 overflow', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonthsClamped('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonthsClamped('2026-10-31', 4)).toBe('2027-02-28');
  });

  it('validates strict YYYY-MM-DD calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
  });

  it('formats and shifts local calendar dates without UTC drift', () => {
    const localMidnight = new Date(2026, 0, 15, 0, 5, 0);
    expect(getLocalDateStr(localMidnight)).toBe('2026-01-15');
    expect(addDaysToDateStr('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDateStr('2024-03-01', -1)).toBe('2024-02-29');
  });

  it('handles INR integer minor units (paise) accurately', () => {
    expect(parseRupeesToMinor('120.50')).toBe(12050);
    expect(parseRupeesToMinor('1500')).toBe(150000);
    expect(parseRupeesToMinor('-1')).toBeNull();
    expect(parseRupeesToMinor('')).toBeNull();

    expect(formatInr(12050)).toBe('₹120.50');
    expect(formatInr(150000)).toBe('₹1,500');

    expect(formatMoney(12050, 'USD')).toBe('$120.50');
    expect(formatMoney(-2500, 'EUR')).toBe('-€25');

    setActiveCurrencyCode('GBP');
    expect(getActiveCurrencyCode()).toBe('GBP');
    expect(formatInr(4250)).toBe('£42.50');
    setActiveCurrencyCode('INR');
  });

  it('computes next due dates and notification trigger dates', () => {
    expect(
      computeNextDueDate(
        {
          id: 's1',
          assetId: 'a1',
          assetName: 'Activa',
          title: 'Oil Change',
          scheduleKind: 'recurring_time',
          intervalMonths: 4,
          leadDays: 10,
          isActive: true,
        },
        '2026-10-31'
      )
    ).toBe('2027-02-28');

    const now = parseLocalDate('2026-06-10', 10, 0);
    const normal = resolveScheduleTriggerDate(
      { nextDueDate: '2026-06-25', leadDays: 10, snoozedUntil: null },
      now
    );
    expect(normal && getLocalDateStr(normal)).toBe('2026-06-15');

    const snoozed = resolveScheduleTriggerDate(
      { nextDueDate: '2026-06-25', leadDays: 10, snoozedUntil: '2026-06-20' },
      now
    );
    expect(snoozed && getLocalDateStr(snoozed)).toBe('2026-06-20');

    const fallback = resolveScheduleTriggerDate(
      { nextDueDate: '2026-06-13', leadDays: 10, snoozedUntil: null },
      now
    );
    expect(fallback && getLocalDateStr(fallback)).toBe('2026-06-13');
  });

  it('classifies overdue, due today, due soon, and upcoming schedule dates', () => {
    expect(getDueStatus('2026-12-10', '2026-12-20')).toEqual({
      kind: 'overdue',
      daysDelta: -10,
      label: 'Overdue by 10d',
    });
    expect(getDueStatus('2026-12-20', '2026-12-20')).toEqual({
      kind: 'due_today',
      daysDelta: 0,
      label: 'Due today',
    });
    expect(getDueStatus('2026-12-25', '2026-12-20')).toEqual({
      kind: 'due_soon',
      daysDelta: 5,
      label: 'Due in 5d',
    });
    expect(getDueStatus('2027-02-01', '2026-12-20')?.kind).toBe('upcoming');
    expect(getDueStatus(null, '2026-12-20')).toBeNull();
  });

  it('includes all 8 asset templates', () => {
    expect(ASSET_TEMPLATES.map((t) => t.assetType)).toEqual([
      'vehicle_2w',
      'vehicle_4w',
      'split_ac',
      'ro_purifier',
      'washing_machine',
      'inverter_battery',
      'refrigerator',
      'custom_asset',
    ]);
  });
});
