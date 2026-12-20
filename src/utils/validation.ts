import { isValidIsoDate } from './dates';
import { parseAmountToMinor } from './money';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function validateEmail(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Email address is required.';
  if (trimmed.length > 320 || !EMAIL_REGEX.test(trimmed)) {
    return 'Enter a valid email address (e.g., name@example.com).';
  }
  return null;
}

export function validatePassword(raw: string, minLength = 6): string | null {
  if (!raw) return 'Password is required.';
  if (raw.length < minLength) {
    return `Password must be at least ${minLength} characters long.`;
  }
  return null;
}

export function validateMobile(raw: string, required = false): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return required ? 'Mobile number is required.' : null;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return 'Enter a valid mobile number (7 to 15 digits).';
  }
  if (trimmed.length > 30) {
    return 'Mobile number must be 30 characters or fewer.';
  }
  return null;
}

export function validateBoundedText(
  raw: string,
  label: string,
  options: { required?: boolean; min?: number; max?: number } = {}
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return options.required ? `${label} is required.` : null;
  }
  if (options.min != null && trimmed.length < options.min) {
    return `${label} must be at least ${options.min} characters.`;
  }
  if (options.max != null && trimmed.length > options.max) {
    return `${label} must be ${options.max} characters or fewer.`;
  }
  return null;
}

export function validateIsoDateField(
  raw: string,
  label: string,
  required = false
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return required ? `${label} is required.` : null;
  }
  if (!isValidIsoDate(trimmed)) {
    return `${label} must be a valid calendar date (YYYY-MM-DD).`;
  }
  return null;
}

export function validateIntegerField(
  raw: string,
  label: string,
  options: { required?: boolean; min?: number } = {}
): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      value: null,
      error: options.required ? `${label} is required.` : null,
    };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { value: null, error: `${label} must be a whole number.` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  const minVal = options.min ?? 0;
  if (!Number.isFinite(parsed) || parsed < minVal) {
    return {
      value: null,
      error:
        minVal === 1
          ? `${label} must be greater than zero.`
          : `${label} must be ${minVal} or greater.`,
    };
  }
  return { value: parsed, error: null };
}

export function validateAmountField(
  raw: string,
  options: { required?: boolean; allowZero?: boolean } = {}
): { minor: number; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      minor: 0,
      error: options.required ? 'Enter an amount greater than 0.' : null,
    };
  }
  const minor = parseAmountToMinor(trimmed);
  if (minor == null) {
    return { minor: 0, error: 'Enter a valid numeric amount.' };
  }
  if (!options.allowZero && minor <= 0) {
    return { minor: 0, error: 'Enter an amount greater than 0.' };
  }
  return { minor, error: null };
}
