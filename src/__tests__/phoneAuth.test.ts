import { Platform } from 'react-native';
import { getDoc } from 'firebase/firestore';
import { signInWithPhoneNumber } from 'firebase/auth';
import {
  checkPhoneRegistered,
  normalizePhoneToE164,
  requestPhoneOtp,
  verifyPhoneOtp,
} from '../services/phoneAuth';

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: jest.fn(async (_alg: string, input: string) => {
    // Deterministic 64-char hex mock digest
    const base = Array.from(input)
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('');
    return base.padEnd(64, '0').slice(0, 64);
  }),
}));

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
}));

const mockConfirm = jest.fn();

jest.mock('firebase/auth', () => ({
  RecaptchaVerifier: jest.fn().mockImplementation(() => ({ clear: jest.fn() })),
  signInWithPhoneNumber: jest.fn(),
}));

jest.mock('../services/firebaseClient', () => ({
  isFirebaseConfigured: jest.fn(() => true),
  getFirebaseAuth: jest.fn(() => ({ currentUser: null })),
  getFirestoreDb: jest.fn(() => ({})),
}));

describe('phoneAuth', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalPlatform, configurable: true });
  });

  it('normalizes Indian and international phone numbers to E.164', () => {
    expect(normalizePhoneToE164('9876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164('09876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164('91 98765-43210')).toBe('+919876543210');
    expect(normalizePhoneToE164('+1 415 555 0100')).toBe('+14155550100');
    expect(normalizePhoneToE164('12345')).toBeNull();
    expect(normalizePhoneToE164('')).toBeNull();
  });

  it('refuses to send SMS OTP when phone number is NOT in phoneIndex', async () => {
    (getDoc as jest.Mock).mockResolvedValue({ exists: () => false, data: () => null });

    await expect(checkPhoneRegistered('9876543210')).resolves.toBe(false);
    await expect(requestPhoneOtp('9876543210')).rejects.toThrow(/not registered/i);
    expect(signInWithPhoneNumber).not.toHaveBeenCalled();
  });

  it('sends OTP on web and verifies 6-digit code when phone matches phoneIndex', async () => {
    (getDoc as jest.Mock).mockResolvedValue({ exists: () => true, data: () => ({ exists: true }) });
    mockConfirm.mockResolvedValue({ user: { uid: 'uid_phone_1' } });
    (signInWithPhoneNumber as jest.Mock).mockResolvedValue({ confirm: mockConfirm });

    const req = await requestPhoneOtp('9876543210');
    expect(req.mode).toBe('firebase_web');
    expect(req.phoneE164).toBe('+919876543210');
    expect(signInWithPhoneNumber).toHaveBeenCalledTimes(1);

    const uid = await verifyPhoneOtp('123456');
    expect(uid).toBe('uid_phone_1');
    expect(mockConfirm).toHaveBeenCalledWith('123456');
  });

  it('returns native_unavailable guidance on Android/iOS after matching DB', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    (getDoc as jest.Mock).mockResolvedValue({ exists: () => true, data: () => ({ exists: true }) });

    const req = await requestPhoneOtp('9876543210');
    expect(req.mode).toBe('native_unavailable');
    expect(signInWithPhoneNumber).not.toHaveBeenCalled();
  });
});
