import { doc, setDoc } from 'firebase/firestore';
import { getDb } from '../db/client';
import { getFirebaseAuth, getFirestoreDb, isFirebaseConfigured } from './firebaseClient';

export interface ReceiptSyncSummary {
  total: number;
  synced: number;
  pending: number;
  failed: number;
}

interface PendingAttachmentRow {
  id: string;
  expense_id: string | null;
  asset_id: string | null;
  local_uri: string;
  mime_type: string;
  remote_url: string | null;
  sync_status: string | null;
  created_at: string;
}

/**
 * Returns local vs. cloud sync counts for `expense_attachments`.
 */
export async function getReceiptSyncSummary(): Promise<ReceiptSyncSummary> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ sync_status: string | null; count: number }>(
    `SELECT COALESCE(sync_status, 'local') AS sync_status, COUNT(*) AS count
     FROM expense_attachments
     GROUP BY COALESCE(sync_status, 'local')`
  );
  let total = 0;
  let synced = 0;
  let pending = 0;
  let failed = 0;
  for (const r of rows) {
    total += r.count;
    if (r.sync_status === 'synced') synced += r.count;
    else if (r.sync_status === 'failed') failed += r.count;
    else pending += r.count;
  }
  return { total, synced, pending, failed };
}

/**
 * Syncs receipt attachment metadata (and remote URL when available) to Cloud Firestore
 * under `users/{uid}/attachments/{id}`. Works safely on Firebase Spark plan without
 * requiring paid Storage buckets, keeping `local_uri` offline-first on device.
 */
export async function syncPendingReceiptMetadata(): Promise<{
  pushed: number;
  skipped: boolean;
}> {
  if (!isFirebaseConfigured()) {
    return { pushed: 0, skipped: true };
  }
  const auth = getFirebaseAuth();
  const uid = auth?.currentUser?.uid;
  const firestore = getFirestoreDb();
  if (!uid || !firestore) {
    return { pushed: 0, skipped: true };
  }

  const db = await getDb();
  const rows = await db.getAllAsync<PendingAttachmentRow>(
    `SELECT id, expense_id, asset_id, local_uri, mime_type, remote_url, sync_status, created_at
     FROM expense_attachments
     WHERE COALESCE(sync_status, 'local') != 'synced'
     ORDER BY created_at ASC
     LIMIT 50`
  );

  let pushed = 0;
  const nowIso = new Date().toISOString();

  for (const row of rows) {
    try {
      await setDoc(
        doc(firestore, 'users', uid, 'attachments', row.id),
        {
          id: row.id,
          expenseId: row.expense_id,
          assetId: row.asset_id,
          mimeType: row.mime_type,
          remoteUrl: row.remote_url ?? null,
          createdAt: row.created_at,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      await db.runAsync(
        `UPDATE expense_attachments
         SET sync_status = 'synced', updated_at = ?
         WHERE id = ?`,
        [nowIso, row.id]
      );
      pushed += 1;
    } catch {
      await db.runAsync(
        `UPDATE expense_attachments
         SET sync_status = 'failed', updated_at = ?
         WHERE id = ?`,
        [nowIso, row.id]
      );
    }
  }

  return { pushed, skipped: false };
}
