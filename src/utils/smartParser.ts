import { ExpenseType } from '../types/models';
import { isValidIsoDate } from './dates';
import { parseAmountToMinor } from './money';

export interface ParsedExpenseDraft {
  amountMinor: number | null;
  expenseDate: string | null;
  merchantName: string | null;
  paymentMethod: 'upi' | 'card' | 'cash' | 'bank_transfer' | null;
  expenseType: ExpenseType | null;
  odometerKm: number | null;
  fuelLitersMl: number | null;
  warrantyExpiresOn: string | null;
  matchedFields: string[];
  confidence: 'high' | 'medium' | 'low';
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function normalizeDateToken(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) && isValidIsoDate(s)) return s;

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    let year = dmy[3];
    if (year.length === 2) year = `20${year}`;
    const candidate = `${year}-${month}-${day}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  // DD Mon YYYY (e.g. 21 Dec 2026)
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})[,\s-]+(\d{2,4})$/);
  if (dMonY) {
    const day = dMonY[1].padStart(2, '0');
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    if (!month) return null;
    let year = dMonY[3];
    if (year.length === 2) year = `20${year}`;
    const candidate = `${year}-${month}-${day}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  return null;
}

function extractAmountMinor(text: string): number | null {
  const patterns = [
    /(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£|aed|sgd)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
    /(?:debited|spent|paid|amount|total|bill|charged)\s*(?:of|by|for|:|-)?\s*(?:rs\.?|inr|₹|usd|\$|eur|€|gbp|£)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const cleaned = m[1].replace(/,/g, '');
      const minor = parseAmountToMinor(cleaned);
      if (minor != null && minor > 0) return minor;
    }
  }
  return null;
}

function extractFirstDate(text: string): string | null {
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1]) {
    const parsed = normalizeDateToken(isoMatch[1]);
    if (parsed) return parsed;
  }
  const dmyMatch = text.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/);
  if (dmyMatch?.[1]) {
    const parsed = normalizeDateToken(dmyMatch[1]);
    if (parsed) return parsed;
  }
  const dMonYMatch = text.match(/\b(\d{1,2}\s+[A-Za-z]{3,9}[,\s-]+\d{2,4})\b/);
  if (dMonYMatch?.[1]) {
    const parsed = normalizeDateToken(dMonYMatch[1]);
    if (parsed) return parsed;
  }
  return null;
}

function extractWarrantyDate(text: string): string | null {
  const m = text.match(
    /(?:warranty(?:\s+valid)?(?:\s+till|\s+until|\s+up\s*to|\s+expires?\s+on|\s*:)?)\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}[,\s-]+\d{2,4})/i
  );
  if (!m?.[1]) return null;
  return normalizeDateToken(m[1]);
}

function extractMerchant(text: string): string | null {
  const patterns = [
    /(?:merchant|vendor|biller|store)\s*:\s*([A-Za-z0-9 &.'-]{2,45})/i,
    /\b(?:paid\s+to|spent\s+at|debited\s+(?:towards|for)|at|to)\s+([A-Za-z0-9][A-Za-z0-9 &.'-]{2,35})(?:\s+on\b|\s+via\b|\s+ref\b|[.,;\n]|$)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const cleaned = m[1].trim().replace(/\s+/g, ' ');
      if (cleaned.length >= 2 && !/^\d+$/.test(cleaned)) {
        return cleaned;
      }
    }
  }
  return null;
}

function extractPaymentMethod(
  text: string
): 'upi' | 'card' | 'cash' | 'bank_transfer' | null {
  const lower = text.toLowerCase();
  if (/\b(upi|gpay|google pay|phonepe|paytm|bhim|vpa)\b/.test(lower)) return 'upi';
  if (/\b(card|visa|mastercard|rupay|debit card|credit card|pos)\b/.test(lower)) return 'card';
  if (/\b(neft|rtgs|imps|netbanking|bank transfer)\b/.test(lower)) return 'bank_transfer';
  if (/\bcash\b/.test(lower)) return 'cash';
  return null;
}

function extractExpenseType(text: string): ExpenseType | null {
  const lower = text.toLowerCase();
  if (/\b(petrol|diesel|fuel|cng|hpcl|iocl|bpcl|indian oil|bharat petroleum|shell|litre|litres|liter|liters|ltr)\b/.test(lower)) {
    return 'fuel';
  }
  if (/\b(insurance|amc|annual maintenance|policy|renewal|premium)\b/.test(lower)) {
    return 'insurance_amc';
  }
  if (/\b(repair|replacement|tyre|tire|battery|brake|clutch|compressor|spare|part)\b/.test(lower)) {
    return 'repair';
  }
  if (/\b(service|oil change|filter|ac service|ro service|tune[\s-]?up|maintenance|wash)\b/.test(lower)) {
    return 'routine_service';
  }
  return null;
}

function extractOdometerKm(text: string): number | null {
  const patterns = [
    /(?:odo(?:meter)?|reading)\s*[:=-]?\s*([0-9][0-9,]{1,6})\s*(?:km|kms)?/i,
    /\b([0-9][0-9,]{2,6})\s*(?:km|kms)\b/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const value = Number.parseInt(m[1].replace(/,/g, ''), 10);
      if (Number.isInteger(value) && value >= 0 && value <= 2_000_000) {
        return value;
      }
    }
  }
  return null;
}

function extractFuelLitersMl(text: string): number | null {
  const m = text.match(/\b([0-9]+(?:\.\d{1,2})?)\s*(?:litres?|liters?|ltrs?|l)\b/i);
  if (!m?.[1]) return null;
  const liters = Number.parseFloat(m[1]);
  if (!Number.isFinite(liters) || liters <= 0 || liters > 500) return null;
  return Math.round(liters * 1000);
}

/**
 * Parses bank/UPI SMS alerts, fuel slips, service invoices, or warranty text snippets
 * completely on-device (offline-first, zero external API calls).
 */
export function parseExpenseOrWarrantyText(rawText: string): ParsedExpenseDraft {
  const text = rawText.trim();
  if (!text) {
    return {
      amountMinor: null,
      expenseDate: null,
      merchantName: null,
      paymentMethod: null,
      expenseType: null,
      odometerKm: null,
      fuelLitersMl: null,
      warrantyExpiresOn: null,
      matchedFields: [],
      confidence: 'low',
    };
  }

  const amountMinor = extractAmountMinor(text);
  const warrantyExpiresOn = extractWarrantyDate(text);
  const expenseDate = extractFirstDate(text);
  const merchantName = extractMerchant(text);
  const paymentMethod = extractPaymentMethod(text);
  const fuelLitersMl = extractFuelLitersMl(text);
  const odometerKm = extractOdometerKm(text);
  const expenseType = extractExpenseType(text) ?? (fuelLitersMl != null ? 'fuel' : null);

  const matchedFields: string[] = [];
  if (amountMinor != null) matchedFields.push('amount');
  if (expenseDate != null) matchedFields.push('date');
  if (merchantName != null) matchedFields.push('merchant');
  if (paymentMethod != null) matchedFields.push('payment');
  if (expenseType != null) matchedFields.push('type');
  if (odometerKm != null) matchedFields.push('odometer');
  if (fuelLitersMl != null) matchedFields.push('fuel_liters');
  if (warrantyExpiresOn != null) matchedFields.push('warranty');

  const confidence: 'high' | 'medium' | 'low' =
    amountMinor != null && matchedFields.length >= 3
      ? 'high'
      : matchedFields.length >= 2
      ? 'medium'
      : 'low';

  return {
    amountMinor,
    expenseDate,
    merchantName,
    paymentMethod,
    expenseType,
    odometerKm,
    fuelLitersMl,
    warrantyExpiresOn,
    matchedFields,
    confidence,
  };
}
