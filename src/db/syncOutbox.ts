import type { SQLiteDatabase } from 'expo-sqlite';

export type SyncEntityType =
  | 'categories'
  | 'assets'
  | 'schedules'
  | 'expenses'
  | 'attachments'
  | 'splitGroups'
  | 'splitGroupMembers'
  | 'splits'
  | 'splitParticipants'
  | 'incomeEntries';
export type SyncOperation = 'upsert' | 'delete';

/**
 * Enqueues a create, update, or delete into `sync_outbox` inside the caller's transaction.
 * Deduplicates by `(entityType, entityId)` so repeated offline edits push only the latest state.
 */
export async function enqueueSyncOutbox(
  db: SQLiteDatabase,
  entityType: SyncEntityType,
  entityId: string,
  operation: SyncOperation,
  updatedAt: string = new Date().toISOString()
): Promise<void> {
  const outboxId = `${entityType}:${entityId}`;
  await db.runAsync(
    `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, updated_at, attempts, last_error)
     VALUES (?, ?, ?, ?, ?, 0, NULL)
     ON CONFLICT(id) DO UPDATE SET
       operation = excluded.operation,
       updated_at = excluded.updated_at,
       attempts = 0,
       last_error = NULL`,
    [outboxId, entityType, entityId, operation, updatedAt]
  );
}
