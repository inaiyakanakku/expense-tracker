import NetInfo from '@react-native-community/netinfo';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDb } from '../db/client';
import { SyncEntityType } from '../db/syncOutbox';
import {
  getFirebaseAuth,
  getFirestoreDb,
  isFirebaseConfigured,
} from './firebaseClient';
import { reconcileAllActiveSchedulesSweep } from './reconcileSweep';

export interface SyncStatus {
  configured: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  uid: string | null;
  email: string | null;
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

export async function getSyncStatus(): Promise<SyncStatus> {
  const configured = isFirebaseConfigured();
  let uid: string | null = null;
  let email: string | null = null;

  if (configured) {
    try {
      const user = getFirebaseAuth().currentUser;
      uid = user?.uid ?? null;
      email = user?.email ?? null;
    } catch {
      uid = null;
      email = null;
    }
  }

  try {
    const db = await getDb();
    const [pendingRow, lastSyncedAt, lastError] = await Promise.all([
      db.getFirstAsync<{ count: number }>(`SELECT COUNT(*) AS count FROM sync_outbox`),
      getMeta(db, 'last_synced_at'),
      getMeta(db, 'last_sync_error'),
    ]);

    return {
      configured,
      isOnline: cachedOnline,
      isSyncing: cachedSyncing,
      uid,
      email,
      pendingCount: pendingRow?.count ?? 0,
      lastSyncedAt,
      lastError,
    };
  } catch {
    return {
      configured,
      isOnline: cachedOnline,
      isSyncing: cachedSyncing,
      uid,
      email,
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
       ELSE 4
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
  const entityOrder: SyncEntityType[] = ['categories', 'assets', 'schedules', 'expenses'];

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

        const table =
          batch.entityType === 'schedules' ? 'maintenance_schedules' : batch.entityType;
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
      await setDoc(
        doc(getFirestoreDb(), 'users', user.uid),
        {
          email: user.email ?? null,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      await bootstrapUserOutboxIfNeeded(db, user.uid);
      const pushed = await pushOutboxChanges(db, user.uid);
      const pulled = await pullRemoteChanges(db, user.uid);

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

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(
    getFirebaseAuth(),
    email.trim(),
    password
  );
  await syncNow('sign_in');
  return cred.user;
}

export async function signUpWithEmail(email: string, password: string): Promise<User> {
  const cred = await createUserWithEmailAndPassword(
    getFirebaseAuth(),
    email.trim(),
    password
  );
  await syncNow('sign_up');
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  await signOut(getFirebaseAuth());
  const db = await getDb();
  await setMeta(db, 'synced_uid', null);
  await setMeta(db, 'last_pulled_at', null);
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
