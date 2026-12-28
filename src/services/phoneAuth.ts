import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirestoreDb, isFirebaseConfigured } from './firebaseClient';

export interface OtpRequestResult {
  phoneE164: string;
  mode: 'firebase_web' | 'native_unavailable';
  message: string;
}

let pendingConfirmation: ConfirmationResult | null = null;
let recaptchaVerifier: RecaptchaVerifier | null = null;

/**
 * Normalizes raw user phone input into E.164 format.
 * - 10-digit numbers default to India (+91).
 * - 12-digit numbers starting with `91` become `+91...`.
 * - Inputs starting with `+` preserve their country code.
 */
export function normalizePhoneToE164(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) {
    if (digits.length < 8 || digits.length > 15) return null;
    return `+${digits}`;
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

/**
 * Computes a deterministic 64-char lowercase SHA-256 hex key for the normalized E.164 phone number.
 * Used as the Firestore `/phoneIndex/{phoneHash}` document ID so raw phone numbers are never exposed publicly.
 */
export async function hashPhoneKey(rawPhone: string): Promise<string> {
  const e164 = normalizePhoneToE164(rawPhone);
  if (!e164) {
    throw new Error('Enter a valid mobile number (e.g., +91 98765 43210).');
  }
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `spendcare_phone_v1:${e164}`
  );
  return digest.toLowerCase();
}

/**
 * Records the user's normalized phone hash in `/phoneIndex/{phoneHash}` (no PII stored).
 * Non-fatal: callers should handle offline/unconfigured gracefully.
 */
export async function registerPhoneInIndex(rawPhone: string | null | undefined): Promise<void> {
  if (!rawPhone || !isFirebaseConfigured()) return;
  const e164 = normalizePhoneToE164(rawPhone);
  if (!e164) return;
  const phoneHash = await hashPhoneKey(e164);
  const db = getFirestoreDb();
  await setDoc(
    doc(db, 'phoneIndex', phoneHash),
    {
      exists: true,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Checks whether the normalized phone number exists in our Firestore `/phoneIndex`.
 * Used strictly before dispatching an SMS OTP so unregistered numbers never trigger SMS costs.
 */
export async function checkPhoneRegistered(rawPhone: string): Promise<boolean> {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase is not configured. Add EXPO_PUBLIC_FIREBASE_* values in .env.');
  }
  const e164 = normalizePhoneToE164(rawPhone);
  if (!e164) {
    throw new Error('Enter a valid mobile number (e.g., +91 98765 43210).');
  }
  const phoneHash = await hashPhoneKey(e164);
  const db = getFirestoreDb();
  const snap = await getDoc(doc(db, 'phoneIndex', phoneHash));
  return snap.exists() && snap.data()?.exists === true;
}

export function clearPendingPhoneOtp(): void {
  pendingConfirmation = null;
  if (recaptchaVerifier) {
    try {
      recaptchaVerifier.clear();
    } catch {
      // ignore cleanup failures
    }
    recaptchaVerifier = null;
  }
}

/**
 * Verifies the phone number exists in our database FIRST, then initiates Firebase Phone Auth SMS OTP.
 * - On Web: uses Firebase `RecaptchaVerifier` + `signInWithPhoneNumber` (works with real SMS and Spark-plan test phone numbers).
 * - On Android/iOS: returns `mode: 'native_unavailable'` with guidance to wire `@react-native-firebase/auth`
 *   (or Cloud Function SMS) once ready to enable native SMS on Blaze.
 */
export async function requestPhoneOtp(
  rawPhone: string,
  recaptchaContainerId = 'spendcare-recaptcha'
): Promise<OtpRequestResult> {
  const e164 = normalizePhoneToE164(rawPhone);
  if (!e164) {
    throw new Error('Enter a valid mobile number (e.g., +91 98765 43210).');
  }

  const exists = await checkPhoneRegistered(e164);
  if (!exists) {
    throw new Error(
      'This mobile number is not registered with SpendCare. Please sign up first or sign in with Email / Google.'
    );
  }

  if (Platform.OS !== 'web') {
    return {
      phoneE164: e164,
      mode: 'native_unavailable',
      message:
        'Number matched! Native Android/iOS SMS OTP requires @react-native-firebase/auth (Blaze plan + SHA-256). Test live SMS OTP on Web or sign in with Email / Google.',
    };
  }

  clearPendingPhoneOtp();
  const auth = getFirebaseAuth();
  recaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
    size: 'invisible',
  });
  pendingConfirmation = await signInWithPhoneNumber(auth, e164, recaptchaVerifier);

  return {
    phoneE164: e164,
    mode: 'firebase_web',
    message: `OTP sent to ${e164}.`,
  };
}

/**
 * Confirms the 6-digit OTP code from the active Firebase Phone Auth session.
 */
export async function verifyPhoneOtp(code: string): Promise<string> {
  const trimmed = code.replace(/\D/g, '');
  if (trimmed.length !== 6) {
    throw new Error('Enter the 6-digit OTP code sent to your phone.');
  }
  if (!pendingConfirmation) {
    throw new Error('No active OTP request found. Please request a new OTP.');
  }
  const credential = await pendingConfirmation.confirm(trimmed);
  clearPendingPhoneOtp();
  return credential.user.uid;
}
