import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { scheduleBackgroundSync } from '../../services/syncService';
import { SplitInviteStatus } from '../../utils/splitMath';

export interface SplitGroupRow {
  id: string;
  name: string;
  icon: string | null;
  default_currency: string;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

export interface SplitGroupMemberRow {
  id: string;
  group_id: string;
  display_name: string;
  phone: string | null;
  app_uid: string | null;
  is_app_user: number;
  invite_status: SplitInviteStatus;
  is_active: number;
  sort_order: number;
  updated_at: string;
}

export interface SplitGroupWithCounts extends SplitGroupRow {
  active_member_count: number;
  app_user_count: number;
  guest_count: number;
}

/**
 * Normalizes phone numbers by stripping non-digits and normalizing Indian `+91` / `91` 12-digit
 * numbers down to their canonical 10-digit suffix when applicable.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export async function listSplitGroupsWithCounts(
  includeArchived = false
): Promise<SplitGroupWithCounts[]> {
  const db = await getDb();
  const where = includeArchived ? '' : 'WHERE g.is_archived = 0';
  return db.getAllAsync<SplitGroupWithCounts>(
    `SELECT
       g.id, g.name, g.icon, g.default_currency, g.is_archived, g.created_at, g.updated_at,
       COUNT(CASE WHEN m.is_active = 1 THEN 1 END) AS active_member_count,
       COUNT(CASE WHEN m.is_active = 1 AND m.is_app_user = 1 THEN 1 END) AS app_user_count,
       COUNT(CASE WHEN m.is_active = 1 AND m.is_app_user = 0 THEN 1 END) AS guest_count
     FROM split_groups g
     LEFT JOIN split_group_members m ON m.group_id = g.id
     ${where}
     GROUP BY g.id
     ORDER BY g.is_archived ASC, g.name ASC`
  );
}

export async function getSplitGroupMembers(
  groupId: string,
  includeInactive = false
): Promise<SplitGroupMemberRow[]> {
  const db = await getDb();
  const activeFilter = includeInactive ? '' : 'AND is_active = 1';
  return db.getAllAsync<SplitGroupMemberRow>(
    `SELECT id, group_id, display_name, phone, app_uid, is_app_user, invite_status, is_active, sort_order, updated_at
     FROM split_group_members
     WHERE group_id = ? ${activeFilter}
     ORDER BY sort_order ASC, display_name ASC`,
    [groupId]
  );
}

export async function createSplitGroup(input: {
  id?: string;
  name: string;
  icon?: string | null;
  defaultCurrency?: string;
  members?: {
    displayName: string;
    phone?: string | null;
    appUid?: string | null;
    isAppUser?: boolean;
    inviteStatus?: SplitInviteStatus;
  }[];
}): Promise<SplitGroupRow> {
  const name = input.name.trim();
  if (!name) throw new Error('Group name is required.');
  const id = input.id ?? Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const defaultCurrency = input.defaultCurrency?.trim() || 'INR';
  const db = await getDb();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO split_groups (id, name, icon, default_currency, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
      [id, name, input.icon ?? null, defaultCurrency, nowIso, nowIso]
    );
    await enqueueSyncOutbox(db, 'splitGroups', id, 'upsert', nowIso);

    const members = input.members ?? [];
    for (let i = 0; i < members.length; i++) {
      const m = members[i];
      const displayName = m.displayName.trim();
      if (!displayName) continue;
      const memberId = Crypto.randomUUID();
      const phone = normalizePhone(m.phone);
      const isAppUser = m.isAppUser || Boolean(m.appUid) ? 1 : 0;
      const inviteStatus: SplitInviteStatus =
        m.inviteStatus ?? (isAppUser ? 'joined' : 'not_invited');

      await db.runAsync(
        `INSERT INTO split_group_members (
           id, group_id, display_name, phone, app_uid, is_app_user, invite_status, is_active, sort_order, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [memberId, id, displayName, phone, m.appUid ?? null, isAppUser, inviteStatus, i, nowIso]
      );
      await enqueueSyncOutbox(db, 'splitGroupMembers', memberId, 'upsert', nowIso);
    }
  });

  scheduleBackgroundSync();
  return {
    id,
    name,
    icon: input.icon ?? null,
    default_currency: defaultCurrency,
    is_archived: 0,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export async function addOrUpdateGroupMember(input: {
  id?: string;
  groupId: string;
  displayName: string;
  phone?: string | null;
  appUid?: string | null;
  isAppUser?: boolean;
  inviteStatus?: SplitInviteStatus;
  sortOrder?: number;
}): Promise<SplitGroupMemberRow> {
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error('Member name is required.');
  const db = await getDb();
  const id = input.id ?? Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const phone = normalizePhone(input.phone);
  const isAppUser = input.isAppUser || Boolean(input.appUid) ? 1 : 0;
  const inviteStatus: SplitInviteStatus =
    input.inviteStatus ?? (isAppUser ? 'joined' : 'not_invited');
  const sortOrder = input.sortOrder ?? 0;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO split_group_members (
         id, group_id, display_name, phone, app_uid, is_app_user, invite_status, is_active, sort_order, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         display_name = excluded.display_name,
         phone = excluded.phone,
         app_uid = excluded.app_uid,
         is_app_user = excluded.is_app_user,
         invite_status = excluded.invite_status,
         is_active = 1,
         sort_order = excluded.sort_order,
         updated_at = excluded.updated_at`,
      [id, input.groupId, displayName, phone, input.appUid ?? null, isAppUser, inviteStatus, sortOrder, nowIso]
    );
    await enqueueSyncOutbox(db, 'splitGroupMembers', id, 'upsert', nowIso);
  });

  scheduleBackgroundSync();
  return {
    id,
    group_id: input.groupId,
    display_name: displayName,
    phone,
    app_uid: input.appUid ?? null,
    is_app_user: isAppUser,
    invite_status: inviteStatus,
    is_active: 1,
    sort_order: sortOrder,
    updated_at: nowIso,
  };
}

export async function removeGroupMember(memberId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE split_group_members SET is_active = 0, updated_at = ? WHERE id = ?`,
      [nowIso, memberId]
    );
    await enqueueSyncOutbox(db, 'splitGroupMembers', memberId, 'upsert', nowIso);
  });
  scheduleBackgroundSync();
}

export async function linkGroupMemberToAppUser(
  memberId: string,
  appUid: string,
  phone?: string | null
): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const normalizedPhone = normalizePhone(phone);
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE split_group_members
       SET app_uid = ?,
           phone = COALESCE(?, phone),
           is_app_user = 1,
           invite_status = 'joined',
           updated_at = ?
       WHERE id = ?`,
      [appUid, normalizedPhone, nowIso, memberId]
    );
    await enqueueSyncOutbox(db, 'splitGroupMembers', memberId, 'upsert', nowIso);
  });
  scheduleBackgroundSync();
}

export async function archiveSplitGroup(groupId: string): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE split_groups SET is_archived = 1, updated_at = ? WHERE id = ?`,
      [nowIso, groupId]
    );
    await enqueueSyncOutbox(db, 'splitGroups', groupId, 'upsert', nowIso);
  });
  scheduleBackgroundSync();
}
