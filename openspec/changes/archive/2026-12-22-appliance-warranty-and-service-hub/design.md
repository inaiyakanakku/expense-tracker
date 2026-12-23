# Design

## Context

See `proposal.md` for motivation. Currently, `assets.warranty_expires_on` is stored and displayed as a badge on `AssetsHubScreen` and `AssetDetailScreen`, while `maintenance_schedules` handles all reminders (`recurring_time`, `recurring_odometer`, `fixed_date`). Because `createExpenseWithAssetSync` enforces `amountMinor > 0`, free warranty/AMC service visits cannot reset a schedule without creating a dummy paid expense.

## Goals / Non-Goals

**Goals:**
- Reuse the existing `maintenance_schedules` table, notification reconciliation engine, and Firestore sync outbox without breaking schema compatibility.
- Provide clear visual distinction between overdue, due-today, and upcoming maintenance/warranty items.
- Allow zero-cost warranty/AMC service completion without relaxing `amountMinor > 0` validation on paid expenses.

**Non-Goals:**
- Cloud file storage for warranty PDFs/images (receipts and warranty docs stay local on Spark plan).
- Automated FX conversion or household multi-user sharing.

## Decisions

- **Warranty reminder as a `fixed_date` schedule (`title = 'Warranty Expiry'`, `lead_days = 30`)**:
  - *Rationale:* Reuses `reconcileNotificationsForSchedule`, `getDueSoonSchedules`, `snoozeScheduleByDays`, and Firestore `/users/{uid}/schedules/{id}` sync with zero SQLite migration required.
  - *Alternative considered:* Separate notification scheduler for `assets.warranty_expires_on`. Rejected because it duplicates notification ID tracking, snooze state, and sync logic.
  - *Sync helper:* Add `syncWarrantyScheduleForAsset(db, assetId, warrantyExpiresOn, nowIso)` called inside `createAssetFromTemplate` and `updateAssetDetails`.

- **Zero-cost `markScheduleServiced()` repository method instead of allowing `amount_minor = 0` in `expenses`**:
  - *Rationale:* Keeps `validateExpenseInput` strict (`amountMinor > 0`) for financial ledger integrity while letting users advance `last_completed_on`, `next_due_date`, `next_due_km`, clear `snoozed_until`, and update `assets.current_odometer_km` inside `withTransactionAsync`.
  - *Alternative considered:* Allowing `0` minor units in `expenses`. Rejected because it breaks existing validation tests and mixes zero-rupee check-ins with paid spend ledgers.

- **Pure calendar-date helper `getDueStatus(nextDueDate, todayStr)`**:
  - *Rationale:* Computes day delta using `parseLocalDate(dateStr, 12, 0)` (consistent with local calendar date rules in `src/utils/dates.ts`) to return `'overdue' | 'due_today' | 'due_soon' | 'upcoming'` and human-readable labels (`Overdue by 5d`, `Due today`, `Due in 4d`).

## Risks / Trade-offs

- **Existing assets created before this change won't have a `Warranty Expiry` schedule until edited or backfilled** → Mitigation: Run an idempotent startup backfill (guarded by a `sync_meta` key) or create the schedule on `updateAssetDetails` whenever `warranty_expires_on` is present and no active `Warranty Expiry` schedule exists.
- **Users might rename a custom `Warranty Expiry` schedule** → Mitigation: Match by `schedule_kind = 'fixed_date' AND title = 'Warranty Expiry'` (or a deterministic suffix) and fall back cleanly without deleting unrelated custom schedules.
