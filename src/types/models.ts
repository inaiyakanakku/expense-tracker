export type ScheduleKind = 'recurring_time' | 'recurring_odometer' | 'fixed_date';

export type ExpenseType =
  | 'general'
  | 'routine_service'
  | 'repair'
  | 'fuel'
  | 'insurance_amc';

export interface MaintenanceScheduleRecord {
  id: string;
  assetId: string;
  assetName: string;
  title: string;
  scheduleKind: ScheduleKind;
  intervalMonths?: number | null;
  intervalKm?: number | null;
  fixedDueDate?: string | null; // YYYY-MM-DD
  leadDays: number;
  lastCompletedOn?: string | null; // YYYY-MM-DD
  lastOdometerKm?: number | null;
  nextDueDate?: string | null; // YYYY-MM-DD
  nextDueKm?: number | null;
  currentOdometerKm?: number | null;
  snoozedUntil?: string | null; // YYYY-MM-DD
  isActive: boolean;
}
