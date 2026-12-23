import { getDb } from '../db/client';

const BUDGET_META_KEY = 'monthly_budget_minor';

type BudgetListener = (budgetMinor: number | null) => void;
const listeners = new Set<BudgetListener>();

function emit(budgetMinor: number | null) {
  for (const listener of listeners) {
    listener(budgetMinor);
  }
}

export async function getMonthlyBudgetMinor(): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [BUDGET_META_KEY]
  );
  if (!row?.value) return null;
  const parsed = Number.parseInt(row.value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function setMonthlyBudgetMinor(budgetMinor: number | null): Promise<void> {
  const db = await getDb();
  if (budgetMinor == null || budgetMinor <= 0) {
    await db.runAsync(`DELETE FROM sync_meta WHERE key = ?`, [BUDGET_META_KEY]);
    emit(null);
    return;
  }
  if (!Number.isInteger(budgetMinor)) {
    throw new Error('Monthly budget must be stored as integer minor units.');
  }
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [BUDGET_META_KEY, String(budgetMinor)]
  );
  emit(budgetMinor);
}

export function subscribeMonthlyBudget(listener: BudgetListener): () => void {
  listeners.add(listener);
  void getMonthlyBudgetMinor().then(listener).catch(() => {});
  return () => {
    listeners.delete(listener);
  };
}

export interface BudgetStatus {
  budgetMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percentUsed: number;
  state: 'ok' | 'warning' | 'over';
}

export function evaluateBudgetStatus(
  spentMinor: number,
  budgetMinor: number | null | undefined
): BudgetStatus | null {
  if (budgetMinor == null || budgetMinor <= 0) return null;
  const safeSpent = Math.max(0, spentMinor);
  const percentUsed = Math.round((safeSpent / budgetMinor) * 100);
  const state: BudgetStatus['state'] =
    safeSpent > budgetMinor ? 'over' : percentUsed >= 80 ? 'warning' : 'ok';
  return {
    budgetMinor,
    spentMinor: safeSpent,
    remainingMinor: budgetMinor - safeSpent,
    percentUsed,
    state,
  };
}
