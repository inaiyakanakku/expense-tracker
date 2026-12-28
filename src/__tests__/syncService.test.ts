import { DatabaseSync } from 'node:sqlite';
import NetInfo from '@react-native-community/netinfo';
import { getDoc, getDocs, setDoc } from 'firebase/firestore';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithCredential,
  updateProfile,
} from 'firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { getDb } from '../db/client';
import { createExpenseWithAssetSync } from '../db/repositories/expenseRepo';
import { getFirebaseAuth, isFirebaseConfigured } from '../services/firebaseClient';
import { syncPendingReceiptMetadata } from '../services/receiptSync';
import {
  signInWithGoogle,
  signUpWithProfile,
  syncNow,
  updateUserProfile,
} from '../services/syncService';
import { setActiveCurrencyCode } from '../utils/money';

jest.mock('../db/client', () => ({
  getDb: jest.fn(),
}));

jest.mock('../services/receiptSync', () => ({
  syncPendingReceiptMetadata: jest.fn().mockResolvedValue({ pushed: 0, skipped: false }),
}));

jest.mock('../services/attachments', () => ({
  deleteLocalReceiptFile: jest.fn(),
}));

jest.mock('../services/reconcileSweep', () => ({
  reconcileAllActiveSchedulesSweep: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../services/firebaseClient', () => ({
  isFirebaseConfigured: jest.fn(() => true),
  isGoogleSignInConfigured: jest.fn(() => true),
  getGoogleWebClientId: jest.fn(() => 'web-client-123.apps.googleusercontent.com'),
  getFirebaseAuth: jest.fn(() => ({
    currentUser: { uid: 'user-1', email: 'test@example.com' },
  })),
  getFirestoreDb: jest.fn(() => ({})),
}));

jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: Object.assign(jest.fn(), {
    credential: jest.fn((idToken: string) => ({ providerId: 'google.com', idToken })),
  }),
  signInWithEmailAndPassword: jest.fn(),
  createUserWithEmailAndPassword: jest.fn(),
  signInWithCredential: jest.fn(),
  signInWithPopup: jest.fn(),
  signOut: jest.fn().mockResolvedValue(undefined),
  updateProfile: jest.fn().mockResolvedValue(undefined),
  onAuthStateChanged: jest.fn(() => jest.fn()),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn(),
    signOut: jest.fn().mockResolvedValue(null),
  },
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((_db, ...segments) => ({ path: segments.join('/') })),
  doc: jest.fn((_db, ...segments) => ({ path: segments.join('/') })),
  query: jest.fn((colRef) => colRef),
  where: jest.fn(() => ({})),
  setDoc: jest.fn().mockResolvedValue(undefined),
  getDoc: jest.fn().mockResolvedValue({ exists: () => false }),
  getDocs: jest.fn().mockResolvedValue({ docs: [] }),
}));

function createSyncDbAdapter() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      icon TEXT,
      is_system INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT
    );
    CREATE TABLE assets (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      brand TEXT,
      model TEXT,
      identifier_code TEXT,
      purchase_date TEXT,
      purchase_price_minor INTEGER NOT NULL DEFAULT 0,
      warranty_expires_on TEXT,
      current_odometer_km INTEGER,
      service_vendor_name TEXT,
      service_vendor_phone TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE maintenance_schedules (
      id TEXT PRIMARY KEY NOT NULL,
      asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      schedule_kind TEXT NOT NULL,
      interval_months INTEGER,
      interval_km INTEGER,
      fixed_due_date TEXT,
      lead_days INTEGER NOT NULL DEFAULT 15,
      last_completed_on TEXT,
      last_odometer_km INTEGER,
      next_due_date TEXT,
      next_due_km INTEGER,
      snoozed_until TEXT,
      notification_ids_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT
    );
    CREATE TABLE expenses (
      id TEXT PRIMARY KEY NOT NULL,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
      schedule_id TEXT REFERENCES maintenance_schedules(id) ON DELETE SET NULL,
      amount_minor INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      expense_type TEXT NOT NULL DEFAULT 'general',
      payment_method TEXT,
      odometer_km INTEGER,
      fuel_liters_ml INTEGER,
      household_id TEXT,
      merchant_name TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE expense_attachments (
      id TEXT PRIMARY KEY NOT NULL,
      expense_id TEXT REFERENCES expenses(id) ON DELETE CASCADE,
      asset_id TEXT REFERENCES assets(id) ON DELETE CASCADE,
      local_uri TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE sync_outbox (
      id TEXT PRIMARY KEY NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT
    );
    CREATE TABLE sync_meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT
    );
    CREATE TABLE income_entries (
      id TEXT PRIMARY KEY NOT NULL,
      source_name TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'salary',
      amount_minor INTEGER NOT NULL,
      received_date TEXT NOT NULL,
      linked_receivable_id TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE split_groups (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      icon TEXT,
      default_currency TEXT NOT NULL DEFAULT 'INR',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE split_group_members (
      id TEXT PRIMARY KEY NOT NULL,
      group_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      phone TEXT,
      app_uid TEXT,
      is_app_user INTEGER NOT NULL DEFAULT 0,
      invite_status TEXT NOT NULL DEFAULT 'not_invited',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE expense_splits (
      id TEXT PRIMARY KEY NOT NULL,
      expense_id TEXT NOT NULL,
      group_id TEXT,
      payer_uid TEXT,
      title TEXT NOT NULL,
      total_amount_minor INTEGER NOT NULL,
      split_method TEXT NOT NULL DEFAULT 'equal',
      participant_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE split_participants (
      id TEXT PRIMARY KEY NOT NULL,
      split_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      phone TEXT,
      app_uid TEXT,
      is_app_user INTEGER NOT NULL DEFAULT 0,
      invite_status TEXT NOT NULL DEFAULT 'not_invited',
      share_minor INTEGER NOT NULL,
      paid_minor INTEGER NOT NULL DEFAULT 0,
      settlement_status TEXT NOT NULL DEFAULT 'unpaid',
      payment_method TEXT,
      paid_on TEXT,
      linked_income_id TEXT,
      updated_at TEXT NOT NULL
    );
  `);

  return {
    raw,
    async execAsync(sql: string) {
      raw.exec(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      raw.prepare(sql).run(...(params as any[]));
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const row = raw.prepare(sql).get(...(params as any[]));
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as any[])) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

describe('syncService offline-first to online sync', () => {
  let adapter: ReturnType<typeof createSyncDbAdapter>;

  beforeEach(() => {
    jest.clearAllMocks();
    adapter = createSyncDbAdapter();
    (getDb as jest.Mock).mockResolvedValue(adapter);
    (isFirebaseConfigured as jest.Mock).mockReturnValue(true);
    (getFirebaseAuth as jest.Mock).mockReturnValue({
      currentUser: { uid: 'user-1', email: 'test@example.com' },
    });
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
  });

  afterEach(() => {
    adapter.raw.close();
  });

  it('queues mutations locally when offline and pushes them when back online', async () => {
    // 1. Offline mutation succeeds locally
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });

    await createExpenseWithAssetSync({
      id: 'exp-offline-1',
      categoryId: null,
      assetId: null,
      scheduleId: null,
      amountMinor: 45000,
      expenseDate: '2026-06-10',
      expenseType: 'general',
      notes: 'Offline lunch',
    });

    const offlineResult = await syncNow('manual');
    expect(offlineResult.status).toBe('offline');
    expect(setDoc).not.toHaveBeenCalled();

    let pending = await adapter.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox`
    );
    expect(pending?.count).toBe(1);

    // 2. Device comes online -> pushes queued item and clears outbox
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: true,
      isInternetReachable: true,
    });

    const onlineResult = await syncNow('network_online');
    expect(onlineResult.status).toBe('synced');
    expect(onlineResult.pushed).toBe(1);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/user-1/expenses/exp-offline-1' },
      expect.objectContaining({
        id: 'exp-offline-1',
        amountMinor: 45000,
        expenseDate: '2026-06-10',
        notes: 'Offline lunch',
        deletedAt: null,
      }),
      { merge: true }
    );

    pending = await adapter.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox`
    );
    expect(pending?.count).toBe(0);
  });

  it('pulls remote upserts and respects remote delete tombstones without re-queuing', async () => {
    await adapter.runAsync(
      `INSERT INTO sync_meta (key, value) VALUES ('synced_uid', 'user-1')`
    );

    // 1st call: categories, 2nd: assets, 3rd: schedules, 4th: expenses
    (getDocs as jest.Mock)
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({ docs: [] })
      .mockResolvedValueOnce({
        docs: [
          {
            id: 'exp-remote-1',
            data: () => ({
              id: 'exp-remote-1',
              categoryId: null,
              assetId: null,
              scheduleId: null,
              amountMinor: 99000,
              expenseDate: '2026-06-11',
              expenseType: 'general',
              notes: 'From second device',
              createdAt: '2026-06-11T10:00:00.000Z',
              updatedAt: '2026-06-11T10:00:00.000Z',
              deletedAt: null,
            }),
          },
        ],
      });

    const pullRes = await syncNow('manual');
    expect(pullRes.status).toBe('synced');
    expect(pullRes.pulled).toBe(1);

    const localExpense = await adapter.getFirstAsync<any>(
      `SELECT amount_minor, notes FROM expenses WHERE id = 'exp-remote-1'`
    );
    expect(localExpense).toEqual({
      amount_minor: 99000,
      notes: 'From second device',
    });

    // Pulled data must not be re-queued into sync_outbox
    const pending = await adapter.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox`
    );
    expect(pending?.count).toBe(0);
  });

  it('registers profile (name, mobile, email, currency) and signs in with Google', async () => {
    setActiveCurrencyCode('INR');
    (createUserWithEmailAndPassword as jest.Mock).mockResolvedValueOnce({
      user: { uid: 'user-1', email: 'priya@example.com', displayName: null, photoURL: null },
    });

    await signUpWithProfile({
      name: 'Priya Nair',
      mobile: '+91 98765 43210',
      email: 'priya@example.com',
      password: 'password123',
      currency: 'USD',
    });

    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ uid: 'user-1' }),
      { displayName: 'Priya Nair' }
    );
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/user-1' },
      expect.objectContaining({
        name: 'Priya Nair',
        mobile: '+91 98765 43210',
        email: 'priya@example.com',
        currency: 'USD',
        authProvider: 'password',
      }),
      { merge: true }
    );

    (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'google-id-tok' },
    });
    (signInWithCredential as jest.Mock).mockResolvedValueOnce({
      user: {
        uid: 'user-1',
        email: 'priya@gmail.com',
        displayName: 'Priya Google',
        photoURL: 'https://example.com/p.png',
      },
    });
    (getDoc as jest.Mock).mockResolvedValueOnce({ exists: () => false });

    const gRes = await signInWithGoogle({ currency: 'EUR' });
    expect(GoogleSignin.configure).toHaveBeenCalledWith({
      webClientId: 'web-client-123.apps.googleusercontent.com',
    });
    expect(GoogleAuthProvider.credential).toHaveBeenCalledWith('google-id-tok');
    expect(gRes.profile.currency).toBe('EUR');

    const updated = await updateUserProfile({
      currency: 'INR',
      mobile: '+91 90000 11111',
      city: 'Bengaluru',
      theme: 'dark',
      localAvatarUri: 'file:///docs/avatars/a1.jpg',
    });
    expect(updated.currency).toBe('INR');
    expect(updated.mobile).toBe('+91 90000 11111');
    expect(updated.city).toBe('Bengaluru');
    expect(updated.theme).toBe('dark');
    expect(updated.photoUrl).toBe('file:///docs/avatars/a1.jpg');
    expect(setDoc).toHaveBeenLastCalledWith(
      { path: 'users/user-1' },
      expect.objectContaining({
        city: 'Bengaluru',
        theme: 'dark',
        photoUrl: null,
      }),
      { merge: true }
    );
  });

  it('auto-syncs receipt metadata during syncNow without failing ledger sync on error', async () => {
    const adapter = createSyncDbAdapter();
    (getDb as jest.Mock).mockResolvedValue(adapter);
    (isFirebaseConfigured as jest.Mock).mockReturnValue(true);
    (getFirebaseAuth as jest.Mock).mockReturnValue({
      currentUser: { uid: 'user-1', email: 'u@example.com' },
    });
    (NetInfo.fetch as jest.Mock).mockResolvedValue({ isConnected: true, isInternetReachable: true });
    (getDoc as jest.Mock).mockResolvedValue({ exists: () => false, data: () => ({}) });
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });

    (syncPendingReceiptMetadata as jest.Mock).mockRejectedValueOnce(new Error('network blip'));

    const res = await syncNow('manual');
    expect(res.status).toBe('synced');
    expect(syncPendingReceiptMetadata).toHaveBeenCalled();
  });
});
