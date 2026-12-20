export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  label: string;
  locale: string;
}

export const SUPPORTED_CURRENCIES: readonly CurrencyConfig[] = [
  { code: 'INR', symbol: '₹', label: 'INR (₹) · Indian Rupee', locale: 'en-IN' },
  { code: 'USD', symbol: '$', label: 'USD ($) · US Dollar', locale: 'en-US' },
  { code: 'EUR', symbol: '€', label: 'EUR (€) · Euro', locale: 'en-IE' },
  { code: 'GBP', symbol: '£', label: 'GBP (£) · British Pound', locale: 'en-GB' },
  { code: 'AED', symbol: 'AED ', label: 'AED · UAE Dirham', locale: 'en-AE' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (S$) · Singapore Dollar', locale: 'en-SG' },
] as const;

export const DEFAULT_CURRENCY: CurrencyCode = 'INR';

export function isSupportedCurrency(value: string | null | undefined): value is CurrencyCode {
  if (!value) return false;
  return SUPPORTED_CURRENCIES.some((c) => c.code === value);
}

export function normalizeCurrencyCode(value: string | null | undefined): CurrencyCode {
  const upper = value?.trim().toUpperCase();
  if (isSupportedCurrency(upper)) return upper;
  return DEFAULT_CURRENCY;
}

export function getCurrencyConfig(code?: string | null): CurrencyConfig {
  const normalized = normalizeCurrencyCode(code);
  return (
    SUPPORTED_CURRENCIES.find((c) => c.code === normalized) ?? SUPPORTED_CURRENCIES[0]
  );
}
