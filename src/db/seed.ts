import * as Crypto from 'expo-crypto';
import { getDb } from './client';
import { enqueueSyncOutbox } from './syncOutbox';
import { ASSET_TEMPLATES, AssetTemplate } from '../constants/assetTemplates';
import { computeNextDueDate } from '../services/notifications';
import { scheduleBackgroundSync } from '../services/syncService';
import { syncWarrantyScheduleForAsset } from './repositories/assetRepo';
import { syncScheduleNotificationsById } from './repositories/scheduleRepo';
import { getLocalDateStr } from '../utils/dates';

export const SYSTEM_CATEGORIES = [
  { id: 'cat_groceries', name: 'Groceries', icon: 'shopping-cart' },
  { id: 'cat_food_dining', name: 'Food & Dining', icon: 'utensils' },
  { id: 'cat_fuel', name: 'Fuel', icon: 'fuel' },
  { id: 'cat_service_repairs', name: 'Service & Repairs', icon: 'wrench' },
  { id: 'cat_insurance_amc', name: 'Insurance & AMC', icon: 'shield-check' },
  { id: 'cat_utilities', name: 'Utilities & Bills', icon: 'zap' },
  { id: 'cat_bills_emis', name: 'Bills & EMIs', icon: 'calendar' },
  { id: 'cat_education', name: 'Education & Classes', icon: 'book' },
  { id: 'cat_investments', name: 'Investments & Chit', icon: 'trending-up' },
  { id: 'cat_shopping', name: 'Shopping', icon: 'shopping-bag' },
  { id: 'cat_medical', name: 'Medical & Health', icon: 'heart-pulse' },
  { id: 'cat_travel', name: 'Travel & Transit', icon: 'train' },
  { id: 'cat_other', name: 'Other', icon: 'circle-dot' },
] as const;

export async function seedDefaultCategories(): Promise<void> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    for (const cat of SYSTEM_CATEGORIES) {
      await db.runAsync(
        `INSERT OR IGNORE INTO categories (id, name, icon, is_system, updated_at)
         VALUES (?, ?, ?, 1, ?)`,
        [cat.id, cat.name, cat.icon, nowIso]
      );
    }
  });
}

export interface CreateAssetFromTemplateInput {
  assetType: string;
  customName: string;
  brand?: string;
  model?: string;
  identifierCode?: string;
  purchaseDate?: string;
  purchasePriceMinor?: number;
  warrantyExpiresOn?: string;
  currentOdometerKm?: number;
  lastServicedOn?: string;
  serviceVendorName?: string;
  serviceVendorPhone?: string;
}

export async function createAssetFromTemplate(
  input: CreateAssetFromTemplateInput
): Promise<string> {
  const db = await getDb();
  const template: AssetTemplate =
    ASSET_TEMPLATES.find((t) => t.assetType === input.assetType) ??
    ASSET_TEMPLATES[ASSET_TEMPLATES.length - 1];

  const assetId = Crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const todayStr = getLocalDateStr();
  const baselineDate = input.lastServicedOn ?? input.purchaseDate ?? todayStr;
  const createdScheduleIds: string[] = [];

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO assets (
        id, name, asset_type, brand, model, identifier_code,
        purchase_date, purchase_price_minor, warranty_expires_on,
        current_odometer_km, service_vendor_name, service_vendor_phone,
        is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [
        assetId,
        input.customName.trim(),
        template.assetType,
        input.brand ?? null,
        input.model ?? null,
        input.identifierCode ?? null,
        input.purchaseDate ?? null,
        input.purchasePriceMinor ?? 0,
        input.warrantyExpiresOn ?? null,
        input.currentOdometerKm ?? null,
        input.serviceVendorName ?? null,
        input.serviceVendorPhone ?? null,
        nowIso,
        nowIso,
      ]
    );
    await enqueueSyncOutbox(db, 'assets', assetId, 'upsert', nowIso);

    for (const preset of template.schedules) {
      const scheduleId = Crypto.randomUUID();
      createdScheduleIds.push(scheduleId);

      const nextDueDate =
        preset.intervalMonths != null
          ? computeNextDueDate(
              {
                id: scheduleId,
                assetId,
                assetName: input.customName.trim(),
                title: preset.title,
                scheduleKind: preset.scheduleKind,
                intervalMonths: preset.intervalMonths,
                intervalKm: preset.intervalKm,
                leadDays: preset.leadDays,
                lastCompletedOn: baselineDate,
                isActive: true,
              },
              baselineDate
            )
          : null;

      const nextDueKm =
        preset.intervalKm != null && input.currentOdometerKm != null
          ? input.currentOdometerKm + preset.intervalKm
          : null;

      await db.runAsync(
        `INSERT INTO maintenance_schedules (
          id, asset_id, title, schedule_kind, interval_months, interval_km,
          lead_days, last_completed_on, last_odometer_km, next_due_date,
          next_due_km, notification_ids_json, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, ?)`,
        [
          scheduleId,
          assetId,
          preset.title,
          preset.scheduleKind,
          preset.intervalMonths ?? null,
          preset.intervalKm ?? null,
          preset.leadDays,
          baselineDate,
          input.currentOdometerKm ?? null,
          nextDueDate,
          nextDueKm,
          nowIso,
        ]
      );
      await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', nowIso);
    }

    const warrantySchedId = await syncWarrantyScheduleForAsset(
      db,
      assetId,
      input.warrantyExpiresOn ?? null,
      nowIso
    );
    if (warrantySchedId) {
      createdScheduleIds.push(warrantySchedId);
    }
  });

  for (const scheduleId of createdScheduleIds) {
    await syncScheduleNotificationsById(scheduleId, { triggerOdometerAlert: true });
  }
  scheduleBackgroundSync();

  return assetId;
}
