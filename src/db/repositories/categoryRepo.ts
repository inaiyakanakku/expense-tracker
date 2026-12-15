import * as Crypto from 'expo-crypto';
import { getDb } from '../client';
import { enqueueSyncOutbox } from '../syncOutbox';
import { scheduleBackgroundSync } from '../../services/syncService';

export interface CategoryRecord {
  id: string;
  name: string;
  icon: string | null;
  is_system: number;
}

export async function listCategories(): Promise<CategoryRecord[]> {
  const db = await getDb();
  return db.getAllAsync<CategoryRecord>(
    `SELECT id, name, icon, is_system
     FROM categories
     ORDER BY is_system DESC, name ASC`
  );
}

export async function createCategory(
  name: string,
  icon = 'tag'
): Promise<CategoryRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Category name is required.');
  }
  if (trimmed.length > 100) {
    throw new Error('Category name must be 100 characters or fewer.');
  }

  const db = await getDb();
  const id = `cat_${Crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO categories (id, name, icon, is_system, updated_at)
       VALUES (?, ?, ?, 0, ?)`,
      [id, trimmed, icon, nowIso]
    );
    await enqueueSyncOutbox(db, 'categories', id, 'upsert', nowIso);
  });

  scheduleBackgroundSync();
  return { id, name: trimmed, icon, is_system: 0 };
}

export async function deleteCustomCategory(categoryId: string): Promise<void> {
  const db = await getDb();
  const existing = await db.getFirstAsync<{ is_system: number }>(
    `SELECT is_system FROM categories WHERE id = ?`,
    [categoryId]
  );
  if (!existing) return;
  if (existing.is_system === 1) {
    throw new Error('System categories cannot be deleted.');
  }

  const nowIso = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM categories WHERE id = ? AND is_system = 0`, [
      categoryId,
    ]);
    await enqueueSyncOutbox(db, 'categories', categoryId, 'delete', nowIso);
  });

  scheduleBackgroundSync();
}
