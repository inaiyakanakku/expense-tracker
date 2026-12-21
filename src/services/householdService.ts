import * as Crypto from 'expo-crypto';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getDb } from '../db/client';
import { getFirebaseAuth, getFirestoreDb, isFirebaseConfigured } from './firebaseClient';

export interface HouseholdInfo {
  id: string;
  name: string;
  inviteCode: string;
  role: 'owner' | 'member';
  syncedToCloud: boolean;
}

const META_KEYS = {
  id: 'household_id',
  name: 'household_name',
  inviteCode: 'household_invite_code',
  role: 'household_role',
  synced: 'household_synced',
} as const;

type HouseholdListener = (info: HouseholdInfo | null) => void;
const listeners = new Set<HouseholdListener>();

function emit(info: HouseholdInfo | null) {
  for (const listener of listeners) {
    listener(info);
  }
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const raw = Crypto.randomUUID().replace(/-/g, '').toUpperCase();
  let code = '';
  for (let i = 0; i < 6; i++) {
    const val = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16) || i * 7;
    code += alphabet[val % alphabet.length];
  }
  return `SC-${code}`;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidInviteCode(code: string): boolean {
  return /^SC-[A-Z0-9]{6}$/.test(normalizeInviteCode(code));
}

async function setMeta(key: string, value: string | null): Promise<void> {
  const db = await getDb();
  if (value == null) {
    await db.runAsync(`DELETE FROM sync_meta WHERE key = ?`, [key]);
  } else {
    await db.runAsync(
      `INSERT INTO sync_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, value]
    );
  }
}

async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [key]
  );
  return row?.value ?? null;
}

export async function getHouseholdInfo(): Promise<HouseholdInfo | null> {
  const [id, name, inviteCode, role, synced] = await Promise.all([
    getMeta(META_KEYS.id),
    getMeta(META_KEYS.name),
    getMeta(META_KEYS.inviteCode),
    getMeta(META_KEYS.role),
    getMeta(META_KEYS.synced),
  ]);
  if (!id || !name || !inviteCode) return null;
  return {
    id,
    name,
    inviteCode,
    role: role === 'owner' ? 'owner' : 'member',
    syncedToCloud: synced === '1',
  };
}

export function subscribeHouseholdInfo(listener: HouseholdListener): () => void {
  listeners.add(listener);
  void getHouseholdInfo().then(listener).catch(() => {});
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Creates a new household group locally and registers it in Firestore when signed in.
 */
export async function createHousehold(rawName: string): Promise<HouseholdInfo> {
  const name = rawName.trim();
  if (name.length < 2 || name.length > 60) {
    throw new Error('Household name must be between 2 and 60 characters.');
  }
  const id = Crypto.randomUUID();
  const inviteCode = generateInviteCode();
  let syncedToCloud = false;

  if (isFirebaseConfigured()) {
    const auth = getFirebaseAuth();
    const uid = auth?.currentUser?.uid;
    const firestore = getFirestoreDb();
    if (uid && firestore) {
      await setDoc(doc(firestore, 'households', inviteCode), {
        id,
        name,
        inviteCode,
        ownerUid: uid,
        memberUids: [uid],
        updatedAt: new Date().toISOString(),
      });
      syncedToCloud = true;
    }
  }

  await Promise.all([
    setMeta(META_KEYS.id, id),
    setMeta(META_KEYS.name, name),
    setMeta(META_KEYS.inviteCode, inviteCode),
    setMeta(META_KEYS.role, 'owner'),
    setMeta(META_KEYS.synced, syncedToCloud ? '1' : '0'),
  ]);

  const info: HouseholdInfo = {
    id,
    name,
    inviteCode,
    role: 'owner',
    syncedToCloud,
  };
  emit(info);
  return info;
}

/**
 * Joins an existing household using its `SC-XXXXXX` invite code.
 * Works offline (records local invite link) and syncs membership to Firestore when signed in.
 */
export async function joinHouseholdByCode(rawCode: string): Promise<HouseholdInfo> {
  const inviteCode = normalizeInviteCode(rawCode);
  if (!isValidInviteCode(inviteCode)) {
    throw new Error('Invite code must match format SC-XXXXXX (e.g. SC-7K4M9P).');
  }

  let id = `hh_${inviteCode.toLowerCase()}`;
  let name = `Household ${inviteCode}`;
  let syncedToCloud = false;

  if (isFirebaseConfigured()) {
    const auth = getFirebaseAuth();
    const uid = auth?.currentUser?.uid;
    const firestore = getFirestoreDb();
    if (uid && firestore) {
      const snap = await getDoc(doc(firestore, 'households', inviteCode));
      if (snap.exists()) {
        const data = snap.data();
        if (typeof data.id === 'string') id = data.id;
        if (typeof data.name === 'string') name = data.name;
        const existingMembers = Array.isArray(data.memberUids)
          ? data.memberUids.filter((m): m is string => typeof m === 'string')
          : [];
        const updatedMembers = existingMembers.includes(uid)
          ? existingMembers
          : [...existingMembers, uid];
        await setDoc(
          doc(firestore, 'households', inviteCode),
          {
            memberUids: updatedMembers,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );
        syncedToCloud = true;
      } else {
        throw new Error(`No household found with invite code ${inviteCode}.`);
      }
    }
  }

  await Promise.all([
    setMeta(META_KEYS.id, id),
    setMeta(META_KEYS.name, name),
    setMeta(META_KEYS.inviteCode, inviteCode),
    setMeta(META_KEYS.role, 'member'),
    setMeta(META_KEYS.synced, syncedToCloud ? '1' : '0'),
  ]);

  const info: HouseholdInfo = {
    id,
    name,
    inviteCode,
    role: 'member',
    syncedToCloud,
  };
  emit(info);
  return info;
}

/**
 * Leaves the current household locally while keeping all existing assets and expenses intact.
 */
export async function leaveHousehold(): Promise<void> {
  await Promise.all([
    setMeta(META_KEYS.id, null),
    setMeta(META_KEYS.name, null),
    setMeta(META_KEYS.inviteCode, null),
    setMeta(META_KEYS.role, null),
    setMeta(META_KEYS.synced, null),
  ]);
  emit(null);
}
