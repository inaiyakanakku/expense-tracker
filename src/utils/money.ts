/**
 * Formats integer paise (minor units) into Indian Rupee display text.
 * Preserves paise when non-zero (e.g. 12050 -> ₹120.50) and keeps whole rupees clean.
 */
export function formatInr(amountMinor: number): string {
  const rupees = amountMinor / 100;
  const hasPaise = Math.abs(amountMinor % 100) !== 0;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  })}`;
}

/**
 * Converts a rupee numeric string into integer minor units (paise), or null if invalid/negative.
 */
export function parseRupeesToMinor(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}
