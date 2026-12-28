import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { getDb } from '../db/client';
import { enqueueSyncOutbox } from '../db/syncOutbox';
import { getLocalDateStr } from '../utils/dates';
import { formatInr } from '../utils/money';
import { reconcileAllActiveSchedulesSweep } from './reconcileSweep';
import { scheduleBackgroundSync } from './syncService';

function escapeCsvField(value: unknown): string {
  if (value == null) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(value: unknown): string {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface BackupPayloadV1 {
  exportedAt: string;
  schemaVersion: 1;
  currency: string;
  data: {
    categories: Record<string, unknown>[];
    assets: Record<string, unknown>[];
    schedules: Record<string, unknown>[];
    expenses: Record<string, unknown>[];
    attachments: Record<string, unknown>[];
    splitGroups?: Record<string, unknown>[];
    splitGroupMembers?: Record<string, unknown>[];
    splits?: Record<string, unknown>[];
    splitParticipants?: Record<string, unknown>[];
  };
}

export function validateBackupPayload(parsed: unknown): BackupPayloadV1 {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is not a valid JSON object.');
  }
  const candidate = parsed as Partial<BackupPayloadV1>;
  if (candidate.schemaVersion !== 1) {
    throw new Error(
      `Unsupported backup schema version: ${String(candidate.schemaVersion ?? 'missing')}.`
    );
  }
  if (!candidate.data || typeof candidate.data !== 'object') {
    throw new Error('Backup file is missing the data section.');
  }
  const { categories, assets, schedules, expenses, attachments } = candidate.data;
  if (
    !Array.isArray(categories) ||
    !Array.isArray(assets) ||
    !Array.isArray(schedules) ||
    !Array.isArray(expenses) ||
    !Array.isArray(attachments)
  ) {
    throw new Error('Backup file data arrays are incomplete or corrupted.');
  }
  return candidate as BackupPayloadV1;
}

export async function exportFullBackupJson(): Promise<string> {
  const db = await getDb();
  const [
    categories,
    assets,
    schedules,
    expenses,
    attachments,
    splitGroups,
    splitGroupMembers,
    splits,
    splitParticipants,
  ] = await Promise.all([
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM categories'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM assets'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM maintenance_schedules'),
    db.getAllAsync<Record<string, unknown>>(
      'SELECT * FROM expenses ORDER BY expense_date DESC'
    ),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM expense_attachments'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM split_groups'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM split_group_members'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM expense_splits'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM split_participants'),
  ]);

  const payload: BackupPayloadV1 = {
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    currency: 'INR',
    data: {
      categories,
      assets,
      schedules,
      expenses,
      attachments,
      splitGroups,
      splitGroupMembers,
      splits,
      splitParticipants,
    },
  };

  const stamp = getLocalDateStr();
  const file = new File(Paths.cache, `ledger-asset-backup-${stamp}.json`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(JSON.stringify(payload, null, 2));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Export Ledger & Asset Backup (JSON)',
    });
  }

  return file.uri;
}

export async function exportExpensesCsv(): Promise<string> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string;
    expense_date: string;
    amount_minor: number;
    expense_type: string;
    payment_method: string | null;
    category_name: string | null;
    asset_name: string | null;
    odometer_km: number | null;
    merchant_name: string | null;
    notes: string | null;
  }>(
    `SELECT
       e.id,
       e.expense_date,
       e.amount_minor,
       e.expense_type,
       e.payment_method,
       c.name AS category_name,
       a.name AS asset_name,
       e.odometer_km,
       e.merchant_name,
       e.notes
     FROM expenses e
     LEFT JOIN categories c ON c.id = e.category_id
     LEFT JOIN assets a ON a.id = e.asset_id
     ORDER BY e.expense_date DESC, e.created_at DESC`
  );

  const headers = [
    'id',
    'date',
    'amount_inr',
    'category',
    'asset',
    'expense_type',
    'payment_method',
    'odometer_km',
    'merchant',
    'notes',
  ];

  const lines = [headers.join(',')];
  for (const r of rows) {
    const amountInr = (r.amount_minor / 100).toFixed(2);
    lines.push(
      [
        escapeCsvField(r.id),
        escapeCsvField(r.expense_date),
        escapeCsvField(amountInr),
        escapeCsvField(r.category_name ?? 'Uncategorized'),
        escapeCsvField(r.asset_name ?? ''),
        escapeCsvField(r.expense_type),
        escapeCsvField(r.payment_method ?? ''),
        escapeCsvField(r.odometer_km ?? ''),
        escapeCsvField(r.merchant_name ?? ''),
        escapeCsvField(r.notes ?? ''),
      ].join(',')
    );
  }

  const stamp = getLocalDateStr();
  const file = new File(Paths.cache, `expenses-${stamp}.csv`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(lines.join('\n'));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: 'Export Expenses Ledger (CSV)',
    });
  }

  return file.uri;
}

export interface RestoreSummary {
  categories: number;
  assets: number;
  schedules: number;
  expenses: number;
  attachments: number;
}

export async function restoreBackupFromJsonString(
  rawJson: string
): Promise<RestoreSummary> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Selected file does not contain valid JSON.');
  }

  const payload = validateBackupPayload(parsed);
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    for (const c of payload.data.categories) {
      const catId = String(c.id);
      const updatedAt = c.updated_at != null ? String(c.updated_at) : nowIso;
      await db.runAsync(
        `INSERT OR REPLACE INTO categories (id, name, icon, is_system, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          catId,
          String(c.name ?? 'Category'),
          c.icon != null ? String(c.icon) : null,
          Number(c.is_system ?? 0),
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'categories', catId, 'upsert', updatedAt);
    }

    for (const a of payload.data.assets) {
      const assetId = String(a.id);
      const createdAt = String(a.created_at ?? nowIso);
      const updatedAt = a.updated_at != null ? String(a.updated_at) : createdAt;
      await db.runAsync(
        `INSERT OR REPLACE INTO assets (
          id, name, asset_type, brand, model, identifier_code,
          purchase_date, purchase_price_minor, warranty_expires_on,
          current_odometer_km, service_vendor_name, service_vendor_phone,
          is_archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          assetId,
          String(a.name ?? 'Asset'),
          String(a.asset_type ?? 'custom_asset'),
          a.brand != null ? String(a.brand) : null,
          a.model != null ? String(a.model) : null,
          a.identifier_code != null ? String(a.identifier_code) : null,
          a.purchase_date != null ? String(a.purchase_date) : null,
          Number(a.purchase_price_minor ?? 0),
          a.warranty_expires_on != null ? String(a.warranty_expires_on) : null,
          a.current_odometer_km != null ? Number(a.current_odometer_km) : null,
          a.service_vendor_name != null ? String(a.service_vendor_name) : null,
          a.service_vendor_phone != null ? String(a.service_vendor_phone) : null,
          Number(a.is_archived ?? 0),
          createdAt,
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'assets', assetId, 'upsert', updatedAt);
    }

    for (const s of payload.data.schedules) {
      const scheduleId = String(s.id);
      const updatedAt = s.updated_at != null ? String(s.updated_at) : nowIso;
      await db.runAsync(
        `INSERT OR REPLACE INTO maintenance_schedules (
          id, asset_id, title, schedule_kind, interval_months, interval_km,
          fixed_due_date, lead_days, last_completed_on, last_odometer_km,
          next_due_date, next_due_km, snoozed_until, notification_ids_json, is_active, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
        [
          scheduleId,
          String(s.asset_id),
          String(s.title ?? 'Maintenance'),
          String(s.schedule_kind ?? 'recurring_time'),
          s.interval_months != null ? Number(s.interval_months) : null,
          s.interval_km != null ? Number(s.interval_km) : null,
          s.fixed_due_date != null ? String(s.fixed_due_date) : null,
          Number(s.lead_days ?? 15),
          s.last_completed_on != null ? String(s.last_completed_on) : null,
          s.last_odometer_km != null ? Number(s.last_odometer_km) : null,
          s.next_due_date != null ? String(s.next_due_date) : null,
          s.next_due_km != null ? Number(s.next_due_km) : null,
          s.snoozed_until != null ? String(s.snoozed_until) : null,
          Number(s.is_active ?? 1),
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'schedules', scheduleId, 'upsert', updatedAt);
    }

    for (const e of payload.data.expenses) {
      const expenseId = String(e.id);
      const createdAt = String(e.created_at ?? nowIso);
      const updatedAt = e.updated_at != null ? String(e.updated_at) : createdAt;
      await db.runAsync(
        `INSERT OR REPLACE INTO expenses (
          id, category_id, asset_id, schedule_id, amount_minor, expense_date,
          expense_type, payment_method, odometer_km, merchant_name, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          expenseId,
          e.category_id != null ? String(e.category_id) : null,
          e.asset_id != null ? String(e.asset_id) : null,
          e.schedule_id != null ? String(e.schedule_id) : null,
          Number(e.amount_minor ?? 0),
          String(e.expense_date),
          String(e.expense_type ?? 'general'),
          e.payment_method != null ? String(e.payment_method) : null,
          e.odometer_km != null ? Number(e.odometer_km) : null,
          e.merchant_name != null ? String(e.merchant_name) : null,
          e.notes != null ? String(e.notes) : null,
          createdAt,
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'expenses', expenseId, 'upsert', updatedAt);
    }

    for (const att of payload.data.attachments) {
      await db.runAsync(
        `INSERT OR IGNORE INTO expense_attachments (
          id, expense_id, asset_id, local_uri, mime_type, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          String(att.id),
          att.expense_id != null ? String(att.expense_id) : null,
          att.asset_id != null ? String(att.asset_id) : null,
          String(att.local_uri ?? ''),
          String(att.mime_type ?? 'image/jpeg'),
          String(att.created_at ?? nowIso),
        ]
      );
    }

    // Optional v6 split tables restored in FK order (preserves v1 backup compatibility)
    for (const g of payload.data.splitGroups ?? []) {
      const groupId = String(g.id);
      const createdAt = String(g.created_at ?? nowIso);
      const updatedAt = g.updated_at != null ? String(g.updated_at) : createdAt;
      await db.runAsync(
        `INSERT OR REPLACE INTO split_groups (
          id, name, icon, default_currency, is_archived, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          groupId,
          String(g.name ?? 'Group'),
          g.icon != null ? String(g.icon) : null,
          String(g.default_currency ?? 'INR'),
          Number(g.is_archived ?? 0),
          createdAt,
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'splitGroups', groupId, 'upsert', updatedAt);
    }

    for (const m of payload.data.splitGroupMembers ?? []) {
      const memberId = String(m.id);
      const updatedAt = m.updated_at != null ? String(m.updated_at) : nowIso;
      await db.runAsync(
        `INSERT OR REPLACE INTO split_group_members (
          id, group_id, display_name, phone, app_uid, is_app_user, invite_status, is_active, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          memberId,
          String(m.group_id),
          String(m.display_name ?? 'Member'),
          m.phone != null ? String(m.phone) : null,
          m.app_uid != null ? String(m.app_uid) : null,
          Number(m.is_app_user ?? 0),
          String(m.invite_status ?? 'not_invited'),
          Number(m.is_active ?? 1),
          Number(m.sort_order ?? 0),
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'splitGroupMembers', memberId, 'upsert', updatedAt);
    }

    for (const sp of payload.data.splits ?? []) {
      const splitId = String(sp.id);
      const createdAt = String(sp.created_at ?? nowIso);
      const updatedAt = sp.updated_at != null ? String(sp.updated_at) : createdAt;
      await db.runAsync(
        `INSERT OR REPLACE INTO expense_splits (
          id, expense_id, group_id, payer_uid, title, total_amount_minor, split_method, participant_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          splitId,
          String(sp.expense_id),
          sp.group_id != null ? String(sp.group_id) : null,
          sp.payer_uid != null ? String(sp.payer_uid) : null,
          String(sp.title ?? 'Split'),
          Number(sp.total_amount_minor ?? 0),
          String(sp.split_method ?? 'equal'),
          Number(sp.participant_count ?? 0),
          createdAt,
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'splits', splitId, 'upsert', updatedAt);
    }

    for (const pt of payload.data.splitParticipants ?? []) {
      const partId = String(pt.id);
      const updatedAt = pt.updated_at != null ? String(pt.updated_at) : nowIso;
      await db.runAsync(
        `INSERT OR REPLACE INTO split_participants (
          id, split_id, display_name, phone, app_uid, is_app_user, invite_status,
          share_minor, paid_minor, settlement_status, payment_method, paid_on, linked_income_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          partId,
          String(pt.split_id),
          String(pt.display_name ?? 'Participant'),
          pt.phone != null ? String(pt.phone) : null,
          pt.app_uid != null ? String(pt.app_uid) : null,
          Number(pt.is_app_user ?? 0),
          String(pt.invite_status ?? 'not_invited'),
          Number(pt.share_minor ?? 0),
          Number(pt.paid_minor ?? 0),
          String(pt.settlement_status ?? 'unpaid'),
          pt.payment_method != null ? String(pt.payment_method) : null,
          pt.paid_on != null ? String(pt.paid_on) : null,
          pt.linked_income_id != null ? String(pt.linked_income_id) : null,
          updatedAt,
        ]
      );
      await enqueueSyncOutbox(db, 'splitParticipants', partId, 'upsert', updatedAt);
    }
  });

  await reconcileAllActiveSchedulesSweep();
  scheduleBackgroundSync();

  return {
    categories: payload.data.categories.length,
    assets: payload.data.assets.length,
    schedules: payload.data.schedules.length,
    expenses: payload.data.expenses.length,
    attachments: payload.data.attachments.length,
  };
}

export async function pickAndRestoreBackupJson(): Promise<RestoreSummary | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/json', '*/*'],
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets[0]?.uri) {
    return null;
  }

  const pickedFile = new File(result.assets[0].uri);
  const rawJson = await pickedFile.text();
  return restoreBackupFromJsonString(rawJson);
}

export async function exportAssetServiceReportPdf(assetId: string): Promise<string> {
  const db = await getDb();

  const asset = await db.getFirstAsync<{
    id: string;
    name: string;
    asset_type: string;
    brand: string | null;
    model: string | null;
    identifier_code: string | null;
    purchase_date: string | null;
    purchase_price_minor: number;
    warranty_expires_on: string | null;
    current_odometer_km: number | null;
    service_vendor_name: string | null;
    service_vendor_phone: string | null;
  }>(`SELECT * FROM assets WHERE id = ?`, [assetId]);

  if (!asset) {
    throw new Error('Asset not found.');
  }

  const [schedules, expenses] = await Promise.all([
    db.getAllAsync<{
      title: string;
      last_completed_on: string | null;
      next_due_date: string | null;
      next_due_km: number | null;
    }>(
      `SELECT title, last_completed_on, next_due_date, next_due_km
       FROM maintenance_schedules
       WHERE asset_id = ? AND is_active = 1
       ORDER BY next_due_date IS NULL, next_due_date ASC`,
      [assetId]
    ),
    db.getAllAsync<{
      expense_date: string;
      expense_type: string;
      amount_minor: number;
      odometer_km: number | null;
      notes: string | null;
      category_name: string | null;
    }>(
      `SELECT e.expense_date, e.expense_type, e.amount_minor, e.odometer_km, e.notes,
              c.name AS category_name
       FROM expenses e
       LEFT JOIN categories c ON c.id = e.category_id
       WHERE e.asset_id = ?
       ORDER BY e.expense_date DESC, e.created_at DESC`,
      [assetId]
    ),
  ]);

  const runningSpendMinor = expenses.reduce((sum, item) => sum + item.amount_minor, 0);
  const totalCostMinor = asset.purchase_price_minor + runningSpendMinor;
  const todayStr = getLocalDateStr();
  const warrantyLabel = !asset.warranty_expires_on
    ? 'Not specified'
    : asset.warranty_expires_on >= todayStr
    ? `Active until ${asset.warranty_expires_on}`
    : `Expired on ${asset.warranty_expires_on}`;

  const scheduleRowsHtml =
    schedules.length === 0
      ? '<tr><td colspan="4">No active maintenance schedules.</td></tr>'
      : schedules
          .map(
            (s) => `
          <tr>
            <td>${escapeHtml(s.title)}</td>
            <td>${escapeHtml(s.last_completed_on ?? '—')}</td>
            <td>${escapeHtml(s.next_due_date ?? '—')}</td>
            <td>${escapeHtml(s.next_due_km != null ? `${s.next_due_km.toLocaleString()} km` : '—')}</td>
          </tr>`
          )
          .join('');

  const expenseRowsHtml =
    expenses.length === 0
      ? '<tr><td colspan="5">No maintenance or expense records logged yet.</td></tr>'
      : expenses
          .map(
            (tx) => `
          <tr>
            <td>${escapeHtml(tx.expense_date)}</td>
            <td>${escapeHtml(tx.category_name ?? tx.expense_type.replace('_', ' '))}</td>
            <td>${escapeHtml(tx.odometer_km != null ? `${tx.odometer_km.toLocaleString()} km` : '—')}</td>
            <td>${escapeHtml(tx.notes ?? '—')}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatInr(tx.amount_minor))}</td>
          </tr>`
          )
          .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #0F172A; padding: 24px; font-size: 12px; }
    h1 { margin: 0 0 4px 0; font-size: 20px; }
    .sub { color: #475569; margin-bottom: 16px; }
    .grid { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
    .box { flex: 1 1 42%; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 8px; padding: 10px; }
    .box-label { font-size: 10px; color: #64748B; text-transform: uppercase; }
    .box-val { font-size: 14px; font-weight: 700; margin-top: 2px; }
    h2 { font-size: 14px; margin: 18px 0 8px 0; border-bottom: 1px solid #E2E8F0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #E2E8F0; padding: 6px 8px; text-align: left; }
    th { background: #F1F5F9; font-weight: 700; }
    .footer { margin-top: 20px; color: #64748B; font-size: 10px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(asset.name)} — Service & Ownership Report</h1>
  <div class="sub">
    ${escapeHtml([asset.brand, asset.model, asset.identifier_code].filter(Boolean).join(' · ') || asset.asset_type.replace('_', ' '))}
    · Generated on ${escapeHtml(todayStr)}
  </div>

  <div class="grid">
    <div class="box">
      <div class="box-label">Purchase Date & Price</div>
      <div class="box-val">${escapeHtml(asset.purchase_date ?? '—')} · ${escapeHtml(formatInr(asset.purchase_price_minor))}</div>
    </div>
    <div class="box">
      <div class="box-label">Warranty Status</div>
      <div class="box-val">${escapeHtml(warrantyLabel)}</div>
    </div>
    <div class="box">
      <div class="box-label">Running Spend / Total Cost</div>
      <div class="box-val">${escapeHtml(formatInr(runningSpendMinor))} / ${escapeHtml(formatInr(totalCostMinor))}</div>
    </div>
    <div class="box">
      <div class="box-label">Odometer & Service Contact</div>
      <div class="box-val">
        ${escapeHtml(asset.current_odometer_km != null ? `${asset.current_odometer_km.toLocaleString()} km` : '—')}
        ${asset.service_vendor_name ? ` · ${escapeHtml(asset.service_vendor_name)}` : ''}
      </div>
    </div>
  </div>

  <h2>Active Maintenance Schedules</h2>
  <table>
    <thead>
      <tr><th>Rule</th><th>Last Completed</th><th>Next Due Date</th><th>Next Due km</th></tr>
    </thead>
    <tbody>${scheduleRowsHtml}</tbody>
  </table>

  <h2>Chronological Service & Expense Log (${expenses.length})</h2>
  <table>
    <thead>
      <tr><th>Date</th><th>Type / Category</th><th>Odometer</th><th>Notes</th><th style="text-align:right;">Amount</th></tr>
    </thead>
    <tbody>${expenseRowsHtml}</tbody>
  </table>

  <div class="footer">Generated offline by Asset & Expense Ledger</div>
</body>
</html>`;

  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `${asset.name} Service Report`,
    });
  }

  return uri;
}
