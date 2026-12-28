import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  CurrencyCode,
  DEFAULT_CURRENCY,
  isSupportedCurrency,
  normalizeCurrencyCode,
} from '../constants/currencies';
import { getDb } from '../db/client';
import { SyncEntityType } from '../db/syncOutbox';
import { ThemeMode, getAppThemeMode, normalizeThemeMode, setAppThemeMode } from '../theme/tokens';
import { getActiveCurrencyCode, setActiveCurrencyCode } from '../utils/money';
import { syncPendingReceiptMetadata } from './receiptSync';
import { registerPhoneInIndex } from './phoneAuth';
import {
  getFirebaseAuth,
  getFirestoreDb,
  getGoogleWebClientId,
  isFirebaseConfigured,
  isGoogleSignInConfigured,
} from './firebaseClient';
import { reconcileAllActiveSchedulesSweep } from './reconcileSweep';

export interface UserProfile {
  name: string | null;
  mobile: string | null;
  email: string | null;
  city: string | null;
  currency: CurrencyCode;
  theme: ThemeMode;
  photoUrl: string | null;
  authProvider: string | null;
}

export interface SignUpInput {
  name: string;
  mobile: string;
  email: string;
  password: string;
  currency: CurrencyCode;
}

export interface GoogleAuthResult {
  user: User;
  profile: UserProfile;
}

export interface SyncStatus {
  configured: boolean;
  googleConfigured: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  uid: string | null;
  email: string | null;
  displayName: string | null;
  mobile: string | null;
  city: string | null;
  photoUrl: string | null;
  currency: CurrencyCode;
  theme: ThemeMode;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface SyncResult {
  status: 'synced' | 'offline' | 'signed_out' | 'unconfigured' | 'error';
  pushed: number;
  pulled: number;
  error?: string;
}

interface OutboxRow {
  id: string;
  entity_type: SyncEntityType;
  entity_id: string;
  operation: 'upsert' | 'delete';
  updated_at: string;
  attempts: number;
}

type SyncListener = (status: SyncStatus) => void;

const listeners = new Set<SyncListener>();
let activeSyncPromise: Promise<SyncResult> | null = null;
let bgSyncTimer: ReturnType<typeof setTimeout> | null = null;
let cachedOnline = true;
let cachedSyncing = false;

async function getMeta(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string | null }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [key]
  );
  return row?.value ?? null;
}

async function setMeta(
  db: SQLiteDatabase,
  key: string,
  value: string | null
): Promise<void> {
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  );
}

function cleanOptionalText(value: string | null | undefined, maxLen: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export async function loadSavedCurrencyPreference(): Promise<CurrencyCode> {
  try {
    const db = await getDb();
    const saved = await getMeta(db, 'preferred_currency');
    return setActiveCurrencyCode(saved ?? DEFAULT_CURRENCY);
  } catch {
    return getActiveCurrencyCode();
  }
}

export async function loadSavedThemePreference(): Promise<ThemeMode> {
  try {
    const db = await getDb();
    const saved = await getMeta(db, 'preferred_theme');
    return setAppThemeMode(saved ?? 'system');
  } catch {
    return getAppThemeMode();
  }
}

function isRemoteHttpUrl(url: string | null | undefined): boolean {
  return Boolean(url && (url.startsWith('https://') || url.startsWith('http://')));
}

async function readLocalProfile(db: SQLiteDatabase, user?: User | null): Promise<UserProfile> {
  const [name, mobile, email, city, currencyMeta, themeMeta, localAvatar, photoUrl, authProvider] =
    await Promise.all([
      getMeta(db, 'profile_name'),
      getMeta(db, 'profile_mobile'),
      getMeta(db, 'profile_email'),
      getMeta(db, 'profile_city'),
      getMeta(db, 'preferred_currency'),
      getMeta(db, 'preferred_theme'),
      getMeta(db, 'profile_local_avatar_uri'),
      getMeta(db, 'profile_photo_url'),
      getMeta(db, 'profile_auth_provider'),
    ]);

  const currency = normalizeCurrencyCode(currencyMeta ?? getActiveCurrencyCode());
  const theme = normalizeThemeMode(themeMeta ?? getAppThemeMode());
  return {
    name: cleanOptionalText(name ?? user?.displayName ?? null, 120),
    mobile: cleanOptionalText(mobile, 30),
    email: cleanOptionalText(email ?? user?.email ?? null, 320),
    city: cleanOptionalText(city, 100),
    currency,
    theme,
    photoUrl: cleanOptionalText(localAvatar ?? photoUrl ?? user?.photoURL ?? null, 250000),
    authProvider: cleanOptionalText(
      authProvider ?? user?.providerData?.[0]?.providerId ?? null,
      40
    ),
  };
}

async function writeLocalProfile(
  db: SQLiteDatabase,
  profile: Partial<UserProfile> & { localAvatarUri?: string | null }
): Promise<void> {
  if (profile.name !== undefined) {
    await setMeta(db, 'profile_name', cleanOptionalText(profile.name, 120));
  }
  if (profile.mobile !== undefined) {
    await setMeta(db, 'profile_mobile', cleanOptionalText(profile.mobile, 30));
  }
  if (profile.email !== undefined) {
    await setMeta(db, 'profile_email', cleanOptionalText(profile.email, 320));
  }
  if (profile.city !== undefined) {
    await setMeta(db, 'profile_city', cleanOptionalText(profile.city, 100));
  }
  if (profile.currency !== undefined) {
    const normalized = normalizeCurrencyCode(profile.currency);
    await setMeta(db, 'preferred_currency', normalized);
    setActiveCurrencyCode(normalized);
  }
  if (profile.theme !== undefined) {
    const normalizedTheme = normalizeThemeMode(profile.theme);
    await setMeta(db, 'preferred_theme', normalizedTheme);
    setAppThemeMode(normalizedTheme);
  }
  if (profile.localAvatarUri !== undefined) {
    await setMeta(
      db,
      'profile_local_avatar_uri',
      cleanOptionalText(profile.localAvatarUri, 250000)
    );
  }
  if (profile.photoUrl !== undefined) {
    if (profile.photoUrl === null || isRemoteHttpUrl(profile.photoUrl)) {
      await setMeta(db, 'profile_photo_url', cleanOptionalText(profile.photoUrl, 500));
    }
  }
  if (profile.authProvider !== undefined) {
    await setMeta(db, 'profile_auth_provider', cleanOptionalText(profile.authProvider, 40));
  }
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const configured = isFirebaseConfigured();
  const googleConfigured =
    Platform.OS === 'web'
      ? configured
      : Boolean(
          configured &&
            (typeof isGoogleSignInConfigured === 'function' ? isGoogleSignInConfigured() : false)
        );
  let uid: string | null = null;
  let user: User | null = null;

  if (configured) {
    try {
      user = getFirebaseAuth().currentUser;
      uid = user?.uid ?? null;
    } catch {
      uid = null;
      user = null;
    }
  }

  try {
    const db = await getDb();
    const [pendingRow, lastSyncedAt, lastError, profile] = await Promise.all([
      db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) AS count FROM sync_outbox`),
      getMeta(db, 'last_synced_at'),
      getMeta(db, 'last_sync_error'),
      readLocalProfile(db, user),
    ]);

    return {
      configured,
      googleConfigured,
      isOnline: cachedOnline,
      isSyncing: cachedSyncing,
      uid,
      email: profile.email ?? user?.email ?? null,
      displayName: profile.name,
      mobile: profile.mobile,
      city: profile.city,
      photoUrl: profile.photoUrl,
      currency: profile.currency,
      theme: profile.theme,
      pendingCount: pendingRow?.count ?? 0,
      lastSyncedAt,
      lastError,
    };
  } catch {
    return {
      configured,
      googleConfigured,
      isOnline: cachedOnline,
      isSyncing: cachedSyncing,
      uid,
      email: user?.email ?? null,
      displayName: cleanOptionalText(user?.displayName ?? null, 120),
      mobile: null,
      city: null,
      photoUrl: cleanOptionalText(user?.photoURL ?? null, 250000),
      currency: getActiveCurrencyCode(),
      theme: getAppThemeMode(),
      pendingCount: 0,
      lastSyncedAt: null,
      lastError: null,
    };
  }
}

export async function emitSyncStatus(): Promise<void> {
  if (listeners.size === 0) return;
  const status = await getSyncStatus();
  for (const listener of listeners) {
    listener(status);
  }
}

export function subscribeSyncStatus(listener: SyncListener): () => void {
  listeners.add(listener);
  void getSyncStatus().then((status) => {
    if (listeners.has(listener)) {
      listener(status);
    }
  });
  return () => {
    listeners.delete(listener);
  };
}

async function bootstrapUserOutboxIfNeeded(
  db: SQLiteDatabase,
  uid: string
): Promise<void> {
  const syncedUid = await getMeta(db, 'synced_uid');
  if (syncedUid === uid) return;

  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (id, entity_type, entity_id, operation, updated_at, attempts)
       SELECT 'categories:' || id, 'categories', id, 'upsert', COALESCE(updated_at, ?), 0 FROM categories`,
      [nowIso]
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (id, entity_type, entity_id, operation, updated_at, attempts)
       SELECT 'assets:' || id, 'assets', id, 'upsert', COALESCE(updated_at, created_at, ?), 0 FROM assets`,
      [nowIso]
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (id, entity_type, entity_id, operation, updated_at, attempts)
       SELECT 'schedules:' || id, 'schedules', id, 'upsert', COALESCE(updated_at, ?), 0 FROM maintenance_schedules`,
      [nowIso]
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (id, entity_type, entity_id, operation, updated_at, attempts)
       SELECT 'expenses:' || id, 'expenses', id, 'upsert', COALESCE(updated_at, created_at, ?), 0 FROM expenses`,
      [nowIso]
    );

    await setMeta(db, 'synced_uid', uid);
    await setMeta(db, 'last_pulled_at', '');
  });
}

async function buildFirestorePayload(
  db: SQLiteDatabase,
  entityType: SyncEntityType,
  entityId: string,
  fallbackUpdatedAt: string
): Promise<Record<string, unknown>> {
  if (entityType === 'categories') {
    const row = await db.getFirstAsync<any>(
      `SELECT * FROM categories WHERE id = ?`,
      [entityId]
    );
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      name: row.name,
      icon: row.icon ?? null,
      isSystem: Boolean(row.is_system),
      updatedAt: row.updated_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'assets') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM assets WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      name: row.name,
      assetType: row.asset_type,
      brand: row.brand ?? null,
      model: row.model ?? null,
      identifierCode: row.identifier_code ?? null,
      purchaseDate: row.purchase_date ?? null,
      purchasePriceMinor: Number(row.purchase_price_minor ?? 0),
      warrantyExpiresOn: row.warranty_expires_on ?? null,
      currentOdometerKm:
        row.current_odometer_km != null ? Number(row.current_odometer_km) : null,
      serviceVendorName: row.service_vendor_name ?? null,
      serviceVendorPhone: row.service_vendor_phone ?? null,
      isArchived: Boolean(row.is_archived),
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? row.created_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'schedules') {
    const row = await db.getFirstAsync<any>(
      `SELECT * FROM maintenance_schedules WHERE id = ?`,
      [entityId]
    );
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      assetId: row.asset_id,
      title: row.title,
      scheduleKind: row.schedule_kind,
      intervalMonths: row.interval_months != null ? Number(row.interval_months) : null,
      intervalKm: row.interval_km != null ? Number(row.interval_km) : null,
      fixedDueDate: row.fixed_due_date ?? null,
      leadDays: Number(row.lead_days ?? 15),
      lastCompletedOn: row.last_completed_on ?? null,
      lastOdometerKm:
        row.last_odometer_km != null ? Number(row.last_odometer_km) : null,
      nextDueDate: row.next_due_date ?? null,
      nextDueKm: row.next_due_km != null ? Number(row.next_due_km) : null,
      snoozedUntil: row.snoozed_until ?? null,
      isActive: Boolean(row.is_active),
      updatedAt: row.updated_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'splitGroups') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM split_groups WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      name: row.name,
      icon: row.icon ?? null,
      defaultCurrency: row.default_currency ?? 'INR',
      isArchived: Boolean(row.is_archived),
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? row.created_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'splitGroupMembers') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM split_group_members WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      groupId: row.group_id,
      displayName: row.display_name,
      phone: row.phone ?? null,
      appUid: row.app_uid ?? null,
      isAppUser: Boolean(row.is_app_user),
      inviteStatus: row.invite_status ?? 'not_invited',
      isActive: Boolean(row.is_active),
      sortOrder: Number(row.sort_order ?? 0),
      updatedAt: row.updated_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'incomeEntries') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM income_entries WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      sourceName: row.source_name,
      sourceType: row.source_type ?? 'other',
      amountMinor: Number(row.amount_minor),
      receivedDate: row.received_date,
      linkedReceivableId: row.linked_receivable_id ?? null,
      notes: row.notes ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? row.created_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'splits') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM expense_splits WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      expenseId: row.expense_id,
      groupId: row.group_id ?? null,
      payerUid: row.payer_uid ?? null,
      title: row.title,
      totalAmountMinor: Number(row.total_amount_minor),
      splitMethod: row.split_method ?? 'equal',
      participantCount: Number(row.participant_count ?? 2),
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? row.created_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  if (entityType === 'splitParticipants') {
    const row = await db.getFirstAsync<any>(`SELECT * FROM split_participants WHERE id = ?`, [entityId]);
    if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
    return {
      id: row.id,
      splitId: row.split_id,
      displayName: row.display_name,
      phone: row.phone ?? null,
      appUid: row.app_uid ?? null,
      isAppUser: Boolean(row.is_app_user),
      inviteStatus: row.invite_status ?? 'not_invited',
      shareMinor: Number(row.share_minor),
      paidMinor: Number(row.paid_minor ?? 0),
      settlementStatus: row.settlement_status ?? 'unpaid',
      paymentMethod: row.payment_method ?? null,
      paidOn: row.paid_on ?? null,
      linkedIncomeId: row.linked_income_id ?? null,
      updatedAt: row.updated_at ?? fallbackUpdatedAt,
      deletedAt: null,
    };
  }

  const row = await db.getFirstAsync<any>(`SELECT * FROM expenses WHERE id = ?`, [entityId]);
  if (!row) return { id: entityId, updatedAt: fallbackUpdatedAt, deletedAt: fallbackUpdatedAt };
  return {
    id: row.id,
    categoryId: row.category_id ?? null,
    assetId: row.asset_id ?? null,
    scheduleId: row.schedule_id ?? null,
    amountMinor: Number(row.amount_minor),
    expenseDate: row.expense_date,
    expenseType: row.expense_type,
    paymentMethod: row.payment_method ?? null,
    odometerKm: row.odometer_km != null ? Number(row.odometer_km) : null,
    merchantName: row.merchant_name ?? null,
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at ?? fallbackUpdatedAt,
    deletedAt: null,
  };
}

async function pushOutboxChanges(db: SQLiteDatabase, uid: string): Promise<number> {
  const items = await db.getAllAsync<OutboxRow>(
    `SELECT * FROM sync_outbox
     ORDER BY CASE entity_type
       WHEN 'categories' THEN 1
       WHEN 'assets' THEN 2
       WHEN 'schedules' THEN 3
       WHEN 'expenses' THEN 4
       WHEN 'splitGroups' THEN 5
       WHEN 'splitGroupMembers' THEN 6
       WHEN 'incomeEntries' THEN 7
       WHEN 'splits' THEN 8
       WHEN 'splitParticipants' THEN 9
       ELSE 10
     END, updated_at ASC`
  );

  if (items.length === 0) return 0;

  const firestore = getFirestoreDb();
  let pushed = 0;

  for (const item of items) {
    try {
      const payload =
        item.operation === 'delete'
          ? {
              id: item.entity_id,
              updatedAt: item.updated_at,
              deletedAt: item.updated_at,
            }
          : await buildFirestorePayload(db, item.entity_type, item.entity_id, item.updated_at);

      await setDoc(
        doc(firestore, 'users', uid, item.entity_type, item.entity_id),
        payload,
        { merge: true }
      );
      await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, [item.id]);
      pushed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync push failed';
      await db.runAsync(
        `UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?`,
        [message, item.id]
      );
      throw err;
    }
  }

  return pushed;
}

async function pullRemoteChanges(db: SQLiteDatabase, uid: string): Promise<number> {
  const firestore = getFirestoreDb();
  const lastPulledAt = (await getMeta(db, 'last_pulled_at')) || '';
  const entityOrder: SyncEntityType[] = [
    'categories',
    'assets',
    'schedules',
    'expenses',
    'splitGroups',
    'splitGroupMembers',
    'incomeEntries',
    'splits',
    'splitParticipants',
  ];

  const remoteBatches = await Promise.all(
    entityOrder.map(async (entityType) => {
      const colRef = collection(firestore, 'users', uid, entityType);
      const q = lastPulledAt
        ? query(colRef, where('updatedAt', '>', lastPulledAt))
        : colRef;
      const snap = await getDocs(q);
      return {
        entityType,
        docs: snap.docs.map((d) => ({ id: d.id, data: d.data() })),
      };
    })
  );

  let pulled = 0;
  let schedulesChanged = false;
  let maxUpdatedAt = lastPulledAt;

  await db.withTransactionAsync(async () => {
    for (const batch of remoteBatches) {
      for (const item of batch.docs) {
        const data = item.data as Record<string, any>;
        const remoteUpdatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : '';
        const remoteDeletedAt = typeof data.deletedAt === 'string' ? data.deletedAt : null;

        if (remoteUpdatedAt > maxUpdatedAt) {
          maxUpdatedAt = remoteUpdatedAt;
        }

        const tableMap: Record<SyncEntityType, string> = {
          categories: 'categories',
          assets: 'assets',
          schedules: 'maintenance_schedules',
          expenses: 'expenses',
          attachments: 'expense_attachments',
          splitGroups: 'split_groups',
          splitGroupMembers: 'split_group_members',
          incomeEntries: 'income_entries',
          splits: 'expense_splits',
          splitParticipants: 'split_participants',
        };
        const table = tableMap[batch.entityType];
        const localRow = await db.getFirstAsync<{ updated_at: string | null }>(
          `SELECT updated_at FROM ${table} WHERE id = ?`,
          [item.id]
        );

        if (remoteDeletedAt) {
          if (!localRow?.updated_at || remoteDeletedAt >= localRow.updated_at) {
            await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, [item.id]);
            await db.runAsync(`DELETE FROM sync_outbox WHERE id = ?`, [
              `${batch.entityType}:${item.id}`,
            ]);
            pulled += 1;
            if (batch.entityType === 'schedules') schedulesChanged = true;
          }
          continue;
        }

        const shouldApply =
          !localRow || !localRow.updated_at || remoteUpdatedAt > localRow.updated_at;
        if (!shouldApply) continue;

        if (batch.entityType === 'categories') {
          await db.runAsync(
            `INSERT INTO categories (id, name, icon, is_system, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               icon = excluded.icon,
               is_system = excluded.is_system,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.name ?? 'Category'),
              data.icon ?? null,
              data.isSystem ? 1 : 0,
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'assets') {
          await db.runAsync(
            `INSERT INTO assets (
               id, name, asset_type, brand, model, identifier_code,
               purchase_date, purchase_price_minor, warranty_expires_on,
               current_odometer_km, service_vendor_name, service_vendor_phone,
               is_archived, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               asset_type = excluded.asset_type,
               brand = excluded.brand,
               model = excluded.model,
               identifier_code = excluded.identifier_code,
               purchase_date = excluded.purchase_date,
               purchase_price_minor = excluded.purchase_price_minor,
               warranty_expires_on = excluded.warranty_expires_on,
               current_odometer_km = excluded.current_odometer_km,
               service_vendor_name = excluded.service_vendor_name,
               service_vendor_phone = excluded.service_vendor_phone,
               is_archived = excluded.is_archived,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.name ?? 'Asset'),
              String(data.assetType ?? 'custom_asset'),
              data.brand ?? null,
              data.model ?? null,
              data.identifierCode ?? null,
              data.purchaseDate ?? null,
              Number(data.purchasePriceMinor ?? 0),
              data.warrantyExpiresOn ?? null,
              data.currentOdometerKm != null ? Number(data.currentOdometerKm) : null,
              data.serviceVendorName ?? null,
              data.serviceVendorPhone ?? null,
              data.isArchived ? 1 : 0,
              String(data.createdAt ?? remoteUpdatedAt),
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'schedules') {
          await db.runAsync(
            `INSERT INTO maintenance_schedules (
               id, asset_id, title, schedule_kind, interval_months, interval_km,
               fixed_due_date, lead_days, last_completed_on, last_odometer_km,
               next_due_date, next_due_km, snoozed_until, notification_ids_json,
               is_active, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               asset_id = excluded.asset_id,
               title = excluded.title,
               schedule_kind = excluded.schedule_kind,
               interval_months = excluded.interval_months,
               interval_km = excluded.interval_km,
               fixed_due_date = excluded.fixed_due_date,
               lead_days = excluded.lead_days,
               last_completed_on = excluded.last_completed_on,
               last_odometer_km = excluded.last_odometer_km,
               next_due_date = excluded.next_due_date,
               next_due_km = excluded.next_due_km,
               snoozed_until = excluded.snoozed_until,
               is_active = excluded.is_active,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.assetId),
              String(data.title ?? 'Maintenance'),
              String(data.scheduleKind ?? 'recurring_time'),
              data.intervalMonths != null ? Number(data.intervalMonths) : null,
              data.intervalKm != null ? Number(data.intervalKm) : null,
              data.fixedDueDate ?? null,
              Number(data.leadDays ?? 15),
              data.lastCompletedOn ?? null,
              data.lastOdometerKm != null ? Number(data.lastOdometerKm) : null,
              data.nextDueDate ?? null,
              data.nextDueKm != null ? Number(data.nextDueKm) : null,
              data.snoozedUntil ?? null,
              data.isActive === false ? 0 : 1,
              remoteUpdatedAt,
            ]
          );
          schedulesChanged = true;
        } else if (batch.entityType === 'splitGroups') {
          await db.runAsync(
            `INSERT INTO split_groups (id, name, icon, default_currency, is_archived, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               icon = excluded.icon,
               default_currency = excluded.default_currency,
               is_archived = excluded.is_archived,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.name ?? 'Group'),
              data.icon ?? null,
              String(data.defaultCurrency ?? 'INR'),
              data.isArchived ? 1 : 0,
              String(data.createdAt ?? remoteUpdatedAt),
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'splitGroupMembers') {
          await db.runAsync(
            `INSERT INTO split_group_members (
               id, group_id, display_name, phone, app_uid, is_app_user, invite_status, is_active, sort_order, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               display_name = excluded.display_name,
               phone = excluded.phone,
               app_uid = excluded.app_uid,
               is_app_user = excluded.is_app_user,
               invite_status = excluded.invite_status,
               is_active = excluded.is_active,
               sort_order = excluded.sort_order,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.groupId),
              String(data.displayName ?? 'Member'),
              data.phone ?? null,
              data.appUid ?? null,
              data.isAppUser ? 1 : 0,
              String(data.inviteStatus ?? 'not_invited'),
              data.isActive === false ? 0 : 1,
              Number(data.sortOrder ?? 0),
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'incomeEntries') {
          await db.runAsync(
            `INSERT INTO income_entries (
               id, source_name, source_type, amount_minor, received_date, linked_receivable_id, notes, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               source_name = excluded.source_name,
               source_type = excluded.source_type,
               amount_minor = excluded.amount_minor,
               received_date = excluded.received_date,
               linked_receivable_id = excluded.linked_receivable_id,
               notes = excluded.notes,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.sourceName ?? 'Income'),
              String(data.sourceType ?? 'other'),
              Number(data.amountMinor ?? 0),
              String(data.receivedDate),
              data.linkedReceivableId ?? null,
              data.notes ?? null,
              String(data.createdAt ?? remoteUpdatedAt),
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'splits') {
          await db.runAsync(
            `INSERT INTO expense_splits (
               id, expense_id, group_id, payer_uid, title, total_amount_minor, split_method, participant_count, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               group_id = excluded.group_id,
               payer_uid = excluded.payer_uid,
               title = excluded.title,
               total_amount_minor = excluded.total_amount_minor,
               split_method = excluded.split_method,
               participant_count = excluded.participant_count,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.expenseId),
              data.groupId ?? null,
              data.payerUid ?? null,
              String(data.title ?? 'Split'),
              Number(data.totalAmountMinor ?? 0),
              String(data.splitMethod ?? 'equal'),
              Number(data.participantCount ?? 2),
              String(data.createdAt ?? remoteUpdatedAt),
              remoteUpdatedAt,
            ]
          );
        } else if (batch.entityType === 'splitParticipants') {
          await db.runAsync(
            `INSERT INTO split_participants (
               id, split_id, display_name, phone, app_uid, is_app_user, invite_status,
               share_minor, paid_minor, settlement_status, payment_method, paid_on, linked_income_id, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               display_name = excluded.display_name,
               phone = excluded.phone,
               app_uid = excluded.app_uid,
               is_app_user = excluded.is_app_user,
               invite_status = excluded.invite_status,
               share_minor = excluded.share_minor,
               paid_minor = excluded.paid_minor,
               settlement_status = excluded.settlement_status,
               payment_method = excluded.payment_method,
               paid_on = excluded.paid_on,
               linked_income_id = excluded.linked_income_id,
               updated_at = excluded.updated_at`,
            [
              item.id,
              String(data.splitId),
              String(data.displayName ?? 'Participant'),
              data.phone ?? null,
              data.appUid ?? null,
              data.isAppUser ? 1 : 0,
              String(data.inviteStatus ?? 'not_invited'),
              Number(data.shareMinor ?? 0),
              Number(data.paidMinor ?? 0),
              String(data.settlementStatus ?? 'unpaid'),
              data.paymentMethod ?? null,
              data.paidOn ?? null,
              data.linkedIncomeId ?? null,
              remoteUpdatedAt,
            ]
          );
        } else {
          await db.runAsync(
            `INSERT INTO expenses (
               id, category_id, asset_id, schedule_id, amount_minor, expense_date,
               expense_type, payment_method, odometer_km, merchant_name, notes,
               created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               category_id = excluded.category_id,
               asset_id = excluded.asset_id,
               schedule_id = excluded.schedule_id,
               amount_minor = excluded.amount_minor,
               expense_date = excluded.expense_date,
               expense_type = excluded.expense_type,
               payment_method = excluded.payment_method,
               odometer_km = excluded.odometer_km,
               merchant_name = excluded.merchant_name,
               notes = excluded.notes,
               updated_at = excluded.updated_at`,
            [
              item.id,
              data.categoryId ?? null,
              data.assetId ?? null,
              data.scheduleId ?? null,
              Number(data.amountMinor ?? 0),
              String(data.expenseDate),
              String(data.expenseType ?? 'general'),
              data.paymentMethod ?? null,
              data.odometerKm != null ? Number(data.odometerKm) : null,
              data.merchantName ?? null,
              data.notes ?? null,
              String(data.createdAt ?? remoteUpdatedAt),
              remoteUpdatedAt,
            ]
          );
        }

        pulled += 1;
      }
    }

    if (maxUpdatedAt && maxUpdatedAt !== lastPulledAt) {
      await setMeta(db, 'last_pulled_at', maxUpdatedAt);
    }
  });

  if (schedulesChanged) {
    await reconcileAllActiveSchedulesSweep();
  }

  return pulled;
}

export async function syncNow(_reason = 'manual'): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async (): Promise<SyncResult> => {
    if (!isFirebaseConfigured()) {
      return { status: 'unconfigured', pushed: 0, pulled: 0 };
    }

    const net = await NetInfo.fetch();
    const online = Boolean(net.isConnected && net.isInternetReachable !== false);
    cachedOnline = online;
    if (!online) {
      await emitSyncStatus();
      return { status: 'offline', pushed: 0, pulled: 0 };
    }

    const auth = getFirebaseAuth();
    const user: User | null = auth.currentUser;
    if (!user) {
      await emitSyncStatus();
      return { status: 'signed_out', pushed: 0, pulled: 0 };
    }

    const db = await getDb();
    cachedSyncing = true;
    await emitSyncStatus();

    try {
      const userDocRef = doc(getFirestoreDb(), 'users', user.uid);
      const localProfile = await readLocalProfile(db, user);
      let mergedProfile: UserProfile = localProfile;

      if (typeof getDoc === 'function') {
        const remoteSnap = await getDoc(userDocRef);
        const remoteData = remoteSnap?.exists?.()
          ? (remoteSnap.data() as Partial<UserProfile> | undefined)
          : undefined;
        if (remoteData) {
          const remoteCurrency = isSupportedCurrency(remoteData.currency)
            ? remoteData.currency
            : undefined;
          const remoteTheme =
            typeof remoteData.theme === 'string'
              ? normalizeThemeMode(remoteData.theme)
              : undefined;
          mergedProfile = {
            name: cleanOptionalText(localProfile.name ?? remoteData.name ?? user.displayName, 120),
            mobile: cleanOptionalText(localProfile.mobile ?? remoteData.mobile, 30),
            email: cleanOptionalText(user.email ?? remoteData.email ?? localProfile.email, 320),
            city: cleanOptionalText(localProfile.city ?? remoteData.city, 100),
            currency:
              (await getMeta(db, 'preferred_currency')) && localProfile.name
                ? localProfile.currency
                : remoteCurrency ?? localProfile.currency,
            theme:
              (await getMeta(db, 'preferred_theme'))
                ? localProfile.theme
                : remoteTheme ?? localProfile.theme,
            photoUrl: cleanOptionalText(
              isRemoteHttpUrl(localProfile.photoUrl)
                ? localProfile.photoUrl
                : user.photoURL ?? remoteData.photoUrl ?? localProfile.photoUrl,
              500
            ),
            authProvider: cleanOptionalText(
              localProfile.authProvider ??
                remoteData.authProvider ??
                user.providerData?.[0]?.providerId,
              40
            ),
          };
          await writeLocalProfile(db, mergedProfile);
        } else {
          await writeLocalProfile(db, mergedProfile);
        }
      }

      const remotePhotoUrl = isRemoteHttpUrl(mergedProfile.photoUrl)
        ? mergedProfile.photoUrl
        : isRemoteHttpUrl(user.photoURL)
        ? user.photoURL
        : null;

      await setDoc(
        userDocRef,
        {
          name: mergedProfile.name,
          mobile: mergedProfile.mobile,
          email: mergedProfile.email ?? user.email ?? null,
          city: mergedProfile.city,
          currency: mergedProfile.currency,
          theme: mergedProfile.theme,
          photoUrl: remotePhotoUrl,
          authProvider: mergedProfile.authProvider,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      await bootstrapUserOutboxIfNeeded(db, user.uid);
      const pushed = await pushOutboxChanges(db, user.uid);
      const pulled = await pullRemoteChanges(db, user.uid);

      try {
        await syncPendingReceiptMetadata();
      } catch {
        // Non-fatal: attachment metadata errors must never block core ledger sync.
      }

      await setMeta(db, 'last_synced_at', new Date().toISOString());
      await setMeta(db, 'last_sync_error', null);

      return { status: 'synced', pushed, pulled };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync failed';
      await setMeta(db, 'last_sync_error', message).catch(() => {});
      return { status: 'error', pushed: 0, pulled: 0, error: message };
    } finally {
      cachedSyncing = false;
      await emitSyncStatus();
    }
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

export function scheduleBackgroundSync(delayMs = 400): void {
  void emitSyncStatus();
  if (bgSyncTimer) {
    clearTimeout(bgSyncTimer);
  }
  bgSyncTimer = setTimeout(() => {
    bgSyncTimer = null;
    void syncNow('local_mutation');
  }, delayMs);
}

export async function updateUserProfile(updates: {
  name?: string | null;
  mobile?: string | null;
  city?: string | null;
  currency?: CurrencyCode;
  theme?: ThemeMode;
  localAvatarUri?: string | null;
}): Promise<UserProfile> {
  const db = await getDb();
  const payload: Partial<UserProfile> & { localAvatarUri?: string | null } = {};
  if (updates.name !== undefined) payload.name = cleanOptionalText(updates.name, 120);
  if (updates.mobile !== undefined) payload.mobile = cleanOptionalText(updates.mobile, 30);
  if (updates.city !== undefined) payload.city = cleanOptionalText(updates.city, 100);
  if (updates.currency !== undefined) payload.currency = normalizeCurrencyCode(updates.currency);
  if (updates.theme !== undefined) payload.theme = normalizeThemeMode(updates.theme);
  if (updates.localAvatarUri !== undefined) {
    payload.localAvatarUri = cleanOptionalText(updates.localAvatarUri, 250000);
  }

  await writeLocalProfile(db, payload);

  const auth = isFirebaseConfigured() ? getFirebaseAuth() : null;
  const user = auth?.currentUser ?? null;
  const nextProfile = await readLocalProfile(db, user);

  if (user && payload.name && typeof updateProfile === 'function') {
    await updateProfile(user, { displayName: payload.name }).catch(() => {});
  }

  if (user && cachedOnline) {
    const remotePhotoUrl = isRemoteHttpUrl(nextProfile.photoUrl)
      ? nextProfile.photoUrl
      : isRemoteHttpUrl(user.photoURL)
      ? user.photoURL
      : null;

    await setDoc(
      doc(getFirestoreDb(), 'users', user.uid),
      {
        name: nextProfile.name,
        mobile: nextProfile.mobile,
        email: nextProfile.email ?? user.email ?? null,
        city: nextProfile.city,
        currency: nextProfile.currency,
        theme: nextProfile.theme,
        photoUrl: remotePhotoUrl,
        authProvider: nextProfile.authProvider,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    if (nextProfile.mobile) {
      await registerPhoneInIndex(nextProfile.mobile).catch(() => {});
    }
  }

  await emitSyncStatus();
  return nextProfile;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(
    getFirebaseAuth(),
    email.trim(),
    password
  );
  const db = await getDb();
  await writeLocalProfile(db, {
    email: cred.user.email ?? email.trim(),
    name: cred.user.displayName ?? undefined,
    photoUrl: cred.user.photoURL ?? undefined,
    authProvider: 'password',
  });
  await syncNow('sign_in');
  return cred.user;
}

export async function signUpWithProfile(input: SignUpInput): Promise<User> {
  const trimmedName = cleanOptionalText(input.name, 120);
  if (!trimmedName) {
    throw new Error('Please enter your full name.');
  }
  const trimmedMobile = cleanOptionalText(input.mobile, 30);
  if (!trimmedMobile || trimmedMobile.replace(/\D/g, '').length < 7) {
    throw new Error('Please enter a valid mobile number.');
  }
  const trimmedEmail = input.email.trim();
  const normalizedCurrency = normalizeCurrencyCode(input.currency);

  const auth = getFirebaseAuth();
  const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, input.password);
  if (typeof updateProfile === 'function') {
    await updateProfile(cred.user, { displayName: trimmedName }).catch(() => {});
  }

  const db = await getDb();
  await writeLocalProfile(db, {
    name: trimmedName,
    mobile: trimmedMobile,
    email: cred.user.email ?? trimmedEmail,
    currency: normalizedCurrency,
    photoUrl: cred.user.photoURL ?? null,
    authProvider: 'password',
  });

  await syncNow('sign_up');
  await registerPhoneInIndex(trimmedMobile).catch(() => {});
  return cred.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  profile?: Partial<Omit<SignUpInput, 'email' | 'password'>>
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(
    getFirebaseAuth(),
    email.trim(),
    password
  );
  if (profile?.name && typeof updateProfile === 'function') {
    await updateProfile(cred.user, { displayName: profile.name.trim() }).catch(() => {});
  }
  const db = await getDb();
  await writeLocalProfile(db, {
    name: profile?.name ?? cred.user.displayName ?? null,
    mobile: profile?.mobile ?? null,
    email: cred.user.email ?? email.trim(),
    currency: profile?.currency ?? getActiveCurrencyCode(),
    authProvider: 'password',
  });
  await syncNow('sign_up');
  if (profile?.mobile) {
    await registerPhoneInIndex(profile.mobile).catch(() => {});
  }
  return cred.user;
}

function getNativeGoogleSignin() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
  return mod.GoogleSignin;
}

export async function signInWithGoogle(options?: {
  currency?: CurrencyCode;
  mobile?: string;
}): Promise<GoogleAuthResult> {
  const auth = getFirebaseAuth();
  let user: User;

  if (Platform.OS === 'web') {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    user = cred.user;
  } else {
    const webClientId = typeof getGoogleWebClientId === 'function' ? getGoogleWebClientId() : '';
    if (!webClientId) {
      throw new Error(
        'Google Sign-In requires EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in your .env configuration.'
      );
    }
    const GoogleSignin = getNativeGoogleSignin();
    GoogleSignin.configure({ webClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') {
      throw new Error('Google sign-in was cancelled.');
    }
    const idToken = response.data.idToken;
    if (!idToken) {
      throw new Error('Google Sign-In did not return an ID token.');
    }
    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(auth, credential);
    user = cred.user;
  }

  const db = await getDb();
  await writeLocalProfile(db, {
    name: cleanOptionalText(user.displayName ?? null, 120),
    mobile: options?.mobile ? cleanOptionalText(options.mobile, 30) : undefined,
    email: cleanOptionalText(user.email ?? null, 320),
    currency: options?.currency ? normalizeCurrencyCode(options.currency) : undefined,
    photoUrl: cleanOptionalText(user.photoURL ?? null, 500),
    authProvider: 'google.com',
  });

  await syncNow('google_sign_in');
  if (options?.mobile) {
    await registerPhoneInIndex(options.mobile).catch(() => {});
  }
  const profile = await readLocalProfile(db, user);
  return { user, profile };
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  await signOut(getFirebaseAuth());
  if (Platform.OS !== 'web') {
    try {
      const GoogleSignin = getNativeGoogleSignin();
      await GoogleSignin.signOut().catch(() => {});
    } catch {
      // Native module unavailable in Jest or environments without Google Play Services.
    }
  }
  const db = await getDb();
  await Promise.all([
    setMeta(db, 'synced_uid', null),
    setMeta(db, 'last_pulled_at', null),
    setMeta(db, 'profile_name', null),
    setMeta(db, 'profile_mobile', null),
    setMeta(db, 'profile_email', null),
    setMeta(db, 'profile_photo_url', null),
    setMeta(db, 'profile_auth_provider', null),
  ]);
  await emitSyncStatus();
}

export function startSyncListeners(): () => void {
  let wasOnline = cachedOnline;

  const unsubscribeNet = NetInfo.addEventListener((state) => {
    const online = Boolean(state.isConnected && state.isInternetReachable !== false);
    const transitionedOnline = !wasOnline && online;
    cachedOnline = online;
    wasOnline = online;
    void emitSyncStatus();
    if (transitionedOnline) {
      void syncNow('network_online');
    }
  });

  let unsubscribeAuth: (() => void) | null = null;
  if (isFirebaseConfigured()) {
    try {
      unsubscribeAuth = onAuthStateChanged(getFirebaseAuth(), (user) => {
        void emitSyncStatus();
        if (user) {
          void syncNow('auth_ready');
        }
      });
    } catch {
      unsubscribeAuth = null;
    }
  }

  return () => {
    unsubscribeNet();
    if (unsubscribeAuth) unsubscribeAuth();
    if (bgSyncTimer) {
      clearTimeout(bgSyncTimer);
      bgSyncTimer = null;
    }
  };
}
