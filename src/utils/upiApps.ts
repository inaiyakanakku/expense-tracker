import { Linking, Platform } from 'react-native';

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'cred' | 'generic';

export interface UpiAppOption {
  id: UpiAppId;
  name: string;
  scheme: string;
  packageName?: string;
}

export const UPI_APP_OPTIONS: UpiAppOption[] = [
  { id: 'gpay', name: 'Google Pay', scheme: 'tez://upi/pay', packageName: 'com.google.android.apps.nbu.paisa.user' },
  { id: 'phonepe', name: 'PhonePe', scheme: 'phonepe://pay', packageName: 'com.phonepe.app' },
  { id: 'paytm', name: 'Paytm', scheme: 'paytmmp://pay', packageName: 'net.one97.paytm' },
  { id: 'bhim', name: 'BHIM', scheme: 'bhim://upi/pay', packageName: 'in.org.npci.upiapp' },
  { id: 'cred', name: 'CRED', scheme: 'credpay://upi/pay', packageName: 'com.dreamplug.androidapp' },
  { id: 'generic', name: 'Any UPI App', scheme: 'upi://pay' },
];

export interface UpiPaymentParams {
  payeeVpa: string;
  payeeName: string;
  amountMinor: number;
  note: string;
  transactionRef: string;
}

export function isValidUpiVpa(vpa: string | null | undefined): boolean {
  if (!vpa) return false;
  return /^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(vpa.trim());
}

/**
 * Builds an RFC-3986 encoded UPI deep-link URL query string from integer minor units.
 */
export function buildUpiQuery(params: UpiPaymentParams): string {
  const pa = params.payeeVpa.trim();
  if (!isValidUpiVpa(pa)) {
    throw new Error('Invalid UPI ID (VPA). Expected format like name@okhdfcbank.');
  }
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new Error('UPI amount must be a positive integer (paise).');
  }
  const amountMajor = (params.amountMinor / 100).toFixed(2);
  const query = [
    `pa=${encodeURIComponent(pa)}`,
    `pn=${encodeURIComponent(params.payeeName.trim() || 'SpendCare')}`,
    `am=${encodeURIComponent(amountMajor)}`,
    `cu=INR`,
    `tn=${encodeURIComponent(params.note.trim().slice(0, 80) || 'Split settlement')}`,
    `tr=${encodeURIComponent(params.transactionRef.trim().slice(0, 35))}`,
  ];
  return query.join('&');
}

export function buildUpiDeepLink(app: UpiAppOption, params: UpiPaymentParams): string {
  return `${app.scheme}?${buildUpiQuery(params)}`;
}

/**
 * Probes installed UPI apps via `Linking.canOpenURL()`.
 * Returns `[]` on Web (where callers should show a copyable UPI ID fallback).
 */
export async function getAvailableUpiApps(): Promise<UpiAppOption[]> {
  if (Platform.OS === 'web') return [];
  const available: UpiAppOption[] = [];
  for (const app of UPI_APP_OPTIONS) {
    try {
      const canOpen = await Linking.canOpenURL(app.scheme);
      if (canOpen) {
        available.push(app);
      }
    } catch {
      // Ignore individual probe errors on restricted OS environments.
    }
  }
  return available;
}

/**
 * Launches the selected UPI app deep link. Never marks the payment as paid automatically —
 * callers must prompt the user to confirm completion when `AppState` returns to `'active'`.
 */
export async function launchUpiApp(
  app: UpiAppOption,
  params: UpiPaymentParams
): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const url = buildUpiDeepLink(app, params);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
