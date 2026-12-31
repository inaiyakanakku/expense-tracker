import {
  CurrencyCode,
  DEFAULT_CURRENCY,
  getCurrencyConfig,
  normalizeCurrencyCode,
} from '../constants/currencies';

type CurrencyListener = (code: CurrencyCode) => void;

let activeCurrencyCode: CurrencyCode = DEFAULT_CURRENCY;
const currencyListeners = new Set<CurrencyListener>();

export function getActiveCurrencyCode(): CurrencyCode {
  return activeCurrencyCode;
}

export function getActiveCurrencySymbol(currencyCode?: string | null): string {
  return getCurrencyConfig(currencyCode ?? activeCurrencyCode).symbol.trim();
}

export function setActiveCurrencyCode(code: string | null | undefined): CurrencyCode {
  const normalized = normalizeCurrencyCode(code);
  if (normalized === activeCurrencyCode) return activeCurrencyCode;
  activeCurrencyCode = normalized;
  for (const listener of currencyListeners) {
    listener(normalized);
  }
  return activeCurrencyCode;
}

export function subscribeActiveCurrency(listener: CurrencyListener): () => void {
  currencyListeners.add(listener);
  listener(activeCurrencyCode);
  return () => {
    currencyListeners.delete(listener);
  };
}

/**
 * Formats integer minor units (e.g. paise/cents) using either the supplied currency
 * code or the user's active currency preference. Preserves decimals when non-zero.
 */
export function formatMoney(amountMinor: number, currencyCode?: string | null): string {
  const config = getCurrencyConfig(currencyCode ?? activeCurrencyCode);
  const absMinor = Math.abs(amountMinor);
  const major = absMinor / 100;
  const hasMinor = absMinor % 100 !== 0;
  const formatted = major.toLocaleString(config.locale, {
    minimumFractionDigits: hasMinor ? 2 : 0,
    maximumFractionDigits: hasMinor ? 2 : 0,
  });
  return amountMinor < 0 ? `-${config.symbol}${formatted}` : `${config.symbol}${formatted}`;
}

/**
 * Backward-compatible formatter helper used throughout the ledger & exports.
 * Delegates to `formatMoney` with the user's active currency (default INR ₹).
 */
export function formatInr(amountMinor: number): string {
  return formatMoney(amountMinor);
}

/**
 * Converts a major-unit numeric string into integer minor units (1/100ths), or null if invalid/negative.
 * Strips commas, spaces, and common currency symbols (e.g. "₹1,500.50" -> 150050).
 */
export function parseAmountToMinor(input: string): number | null {
  const cleaned = input
    .trim()
    .replace(/(?:AED|INR|USD|EUR|GBP|SGD|S\$|Rs\.?)/gi, '')
    .replace(/[₹$€£,\s]/g, '');
  if (!cleaned) return null;
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function parseRupeesToMinor(input: string): number | null {
  return parseAmountToMinor(input);
}
