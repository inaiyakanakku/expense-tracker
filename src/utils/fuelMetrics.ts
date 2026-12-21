export interface FuelExpensePoint {
  id: string;
  expense_date: string;
  amount_minor: number;
  odometer_km: number | null;
  fuel_liters_ml: number | null;
}

export interface FuelInterval {
  id: string;
  expenseDate: string;
  distanceKm: number;
  liters: number;
  kmPerLiter: number;
  costPerKmMinor: number;
  amountMinor: number;
}

export interface FuelEfficiencySummary {
  fillCount: number;
  validIntervalCount: number;
  totalLiters: number;
  totalFuelMinor: number;
  totalDistanceKm: number;
  averageKmPerL: number | null;
  bestKmPerL: number | null;
  avgCostPerKmMinor: number | null;
  latestKmPerL: number | null;
  intervals: FuelInterval[];
}

/**
 * Computes fuel efficiency (`km/L`) and cost per km from vehicle fuel logs.
 * Uses consecutive readings sorted by odometer (ascending) where both
 * `odometer_km` and positive `fuel_liters_ml` are recorded.
 */
export function computeFuelEfficiency(entries: FuelExpensePoint[]): FuelEfficiencySummary {
  const totalFuelMinor = entries.reduce((sum, e) => sum + (e.amount_minor || 0), 0);
  const totalLitersMl = entries.reduce(
    (sum, e) => sum + (e.fuel_liters_ml && e.fuel_liters_ml > 0 ? e.fuel_liters_ml : 0),
    0
  );

  const tracked = entries
    .filter(
      (e): e is FuelExpensePoint & { odometer_km: number; fuel_liters_ml: number } =>
        e.odometer_km != null &&
        Number.isFinite(e.odometer_km) &&
        e.fuel_liters_ml != null &&
        e.fuel_liters_ml > 0
    )
    .sort((a, b) => {
      if (a.odometer_km !== b.odometer_km) return a.odometer_km - b.odometer_km;
      return a.expense_date.localeCompare(b.expense_date);
    });

  const intervals: FuelInterval[] = [];
  let totalDistanceKm = 0;
  let intervalLitersMl = 0;
  let intervalCostMinor = 0;

  for (let i = 1; i < tracked.length; i++) {
    const prev = tracked[i - 1];
    const curr = tracked[i];
    const dist = curr.odometer_km - prev.odometer_km;
    if (dist <= 0) continue;
    const liters = curr.fuel_liters_ml / 1000;
    const kmPerLiter = Number((dist / liters).toFixed(2));
    const costPerKmMinor = Math.round(curr.amount_minor / dist);
    intervals.push({
      id: curr.id,
      expenseDate: curr.expense_date,
      distanceKm: dist,
      liters: Number(liters.toFixed(2)),
      kmPerLiter,
      costPerKmMinor,
      amountMinor: curr.amount_minor,
    });
    totalDistanceKm += dist;
    intervalLitersMl += curr.fuel_liters_ml;
    intervalCostMinor += curr.amount_minor;
  }

  const averageKmPerL =
    intervalLitersMl > 0 && totalDistanceKm > 0
      ? Number((totalDistanceKm / (intervalLitersMl / 1000)).toFixed(2))
      : null;

  const bestKmPerL =
    intervals.length > 0
      ? intervals.reduce((max, item) => Math.max(max, item.kmPerLiter), 0)
      : null;

  const avgCostPerKmMinor =
    totalDistanceKm > 0 ? Math.round(intervalCostMinor / totalDistanceKm) : null;

  const latestKmPerL =
    intervals.length > 0 ? intervals[intervals.length - 1].kmPerLiter : null;

  return {
    fillCount: entries.length,
    validIntervalCount: intervals.length,
    totalLiters: Number((totalLitersMl / 1000).toFixed(2)),
    totalFuelMinor,
    totalDistanceKm,
    averageKmPerL,
    bestKmPerL,
    avgCostPerKmMinor,
    latestKmPerL,
    intervals: [...intervals].reverse(),
  };
}

/**
 * Converts a major fuel quantity string in liters (e.g. "12.5") into integer milliliters.
 */
export function parseFuelLitersToMl(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500) return null;
  return Math.round(parsed * 1000);
}

/**
 * Formats integer milliliters as liters (e.g. 12500 -> "12.5 L").
 */
export function formatFuelLiters(ml: number | null | undefined): string | null {
  if (ml == null || ml <= 0) return null;
  const liters = ml / 1000;
  return `${Number.isInteger(liters) ? liters : Number(liters.toFixed(2))} L`;
}
