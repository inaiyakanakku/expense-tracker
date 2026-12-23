import { getDb } from '../db/client';
import {
  ThemePresetId,
  normalizeThemePresetId,
  setAppThemePresetId,
} from '../theme/presets';

const PRESET_META_KEY = 'preferred_theme_preset';

export async function loadSavedThemePresetPreference(): Promise<ThemePresetId> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string | null }>(
    `SELECT value FROM sync_meta WHERE key = ?`,
    [PRESET_META_KEY]
  );
  const presetId = normalizeThemePresetId(row?.value);
  setAppThemePresetId(presetId);
  return presetId;
}

export async function saveThemePresetPreference(presetId: ThemePresetId): Promise<ThemePresetId> {
  const normalized = normalizeThemePresetId(presetId);
  setAppThemePresetId(normalized);
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [PRESET_META_KEY, normalized]
  );
  return normalized;
}
