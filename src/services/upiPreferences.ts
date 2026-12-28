import { getDb } from '../db/client';
import { isValidUpiVpa } from '../utils/upiApps';

const UPI_VPA_META_KEY = 'profile_upi_vpa';

export async function getProfileUpiVpa(): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [UPI_VPA_META_KEY]
  );
  return row?.value?.trim() || null;
}

export async function setProfileUpiVpa(rawVpa: string | null): Promise<string | null> {
  const db = await getDb();
  const trimmed = rawVpa?.trim() || '';
  if (!trimmed) {
    await db.runAsync(`DELETE FROM sync_meta WHERE key = ?`, [UPI_VPA_META_KEY]);
    return null;
  }
  if (!isValidUpiVpa(trimmed)) {
    throw new Error('Invalid UPI ID (VPA). Expected format like name@okhdfcbank.');
  }
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [UPI_VPA_META_KEY, trimmed]
  );
  return trimmed;
}
