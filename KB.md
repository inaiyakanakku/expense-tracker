# Knowledge Base: Unified Expense & Asset Maintenance Ledger

> **Living Document:** Keep this file updated whenever features, schema, files, permissions, or business rules are added or changed.

---

## 1. Product Vision & Core Principles
- **Goal:** A mobile-first, offline-first personal & household app combining **everyday expense tracking** with **vehicle & appliance maintenance/renewal reminders** and **Total Cost of Ownership (TCO)** analytics.
- **3-Second Logging Rule:** General expense entry (`amount` + `category` + `Save`) must stay fast. Asset linking, schedule resets, odometer readings, and bill photos are optional.
- **Default Locale & Currency:** India (`INR`, `₹`), stored as integer minor units (`amount_minor`, `purchase_price_minor` in paise, e.g., `₹120.50` → `12050`).
- **Local Calendar Dates:** Calendar dates (`expense_date`, `purchase_date`, `warranty_expires_on`, `last_completed_on`, `next_due_date`, `snoozed_until`, `fixed_due_date`) are stored as local `YYYY-MM-DD` strings via `src/utils/dates.ts` — never `toISOString().slice(0, 10)`.

---

## 2. Architecture & Tech Stack (Expo SDK 58)
- **Framework:** React Native (`0.88.2`), React (`19.3.0`), Expo (`~58.1.3`), Expo Router (`src/app/...`) with `experiments.typedRoutes: true` and TypeScript `strict: true` (`tsconfig.json`, `types: ["jest", "node"]`).
- **Testing:** `jest-expo` (`~58.0.16`), `jest` (`~30.5.2`), `@testing-library/react-native` (`^14.1.1`), `@types/jest`, and `@types/node` configured via `jest.config.js`, `jest.setup.ts`, and `npm test`.
- **Local Database:** `expo-sqlite` (`asset_expense_ledger.db`) initialized with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.
- **Atomic Writes:** All mutations creating/updating/deleting assets, schedules, or expenses run inside `db.withTransactionAsync(...)` before reconciling notifications.
- **SDK 58 Native APIs:**
  - `expo-file-system`: Object-oriented `File`, `Directory`, `Paths` (`Paths.document`, `Paths.cache`).
  - `expo-image-manipulator`: `ImageManipulator.manipulate(uri).resize({ width: 1200 }).renderAsync()` + `saveAsync({ compress: 0.65, format: SaveFormat.JPEG })`.
  - `expo-image-picker`: Camera & photo library capture.
  - `expo-notifications`: Date triggers (`SchedulableTriggerInputTypes.DATE`) + Android channel `maintenance-reminders`.
  - `expo-document-picker` & `expo-sharing` & `expo-print`: JSON restore, CSV/JSON share, HTML-to-PDF asset service report.
  - `firebase` + `@react-native-async-storage/async-storage` + `@react-native-community/netinfo`: Offline-first cloud sync via Firebase Auth (Email/Password) and Cloud Firestore (`users/{uid}/categories|assets|schedules|expenses`).
- **Permissions (`app.json`):**
  - iOS: `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`.
  - Android: `CAMERA`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`.

---

## 3. Database Schema Contracts (`PRAGMA user_version = 2`)
Defined in `src/db/client.ts`:
- `categories`: `id` (TEXT PK), `name` (TEXT), `icon` (TEXT), `is_system` (INTEGER 0/1), `updated_at` (TEXT).
- `assets`: `id` (TEXT PK), `name` (TEXT), `asset_type` (TEXT: `vehicle_2w` | `vehicle_4w` | `split_ac` | `ro_purifier` | `washing_machine` | `inverter_battery` | `refrigerator` | `custom_asset`), `brand`, `model`, `identifier_code`, `purchase_date`, `purchase_price_minor` (INTEGER), `warranty_expires_on`, `current_odometer_km` (INTEGER), `service_vendor_name`, `service_vendor_phone`, `is_archived` (INTEGER), `created_at`, `updated_at` (TEXT).
- `maintenance_schedules`: `id` (TEXT PK), `asset_id` (TEXT FK → `assets.id` ON DELETE CASCADE), `title`, `schedule_kind` (`recurring_time` | `recurring_odometer` | `fixed_date`), `interval_months` (INTEGER), `interval_km` (INTEGER), `fixed_due_date`, `lead_days` (INTEGER), `last_completed_on`, `last_odometer_km` (INTEGER), `next_due_date`, `next_due_km` (INTEGER), `snoozed_until`, `notification_ids_json` (TEXT JSON array), `is_active` (INTEGER), `updated_at` (TEXT).
- `expenses`: `id` (TEXT PK), `category_id` (TEXT FK → `categories.id` ON DELETE SET NULL), `asset_id` (TEXT FK → `assets.id` ON DELETE SET NULL), `schedule_id` (TEXT FK → `maintenance_schedules.id` ON DELETE SET NULL), `amount_minor` (INTEGER), `expense_date` (`YYYY-MM-DD`), `expense_type` (`general` | `routine_service` | `repair` | `fuel` | `insurance_amc`), `payment_method`, `odometer_km` (INTEGER), `merchant_name`, `notes`, `created_at`, `updated_at` (TEXT).
- `expense_attachments`: `id` (TEXT PK), `expense_id` (TEXT FK → `expenses.id` ON DELETE CASCADE), `asset_id` (TEXT FK → `assets.id` ON DELETE CASCADE), `local_uri`, `mime_type`, `created_at` (kept local on device; not uploaded to Firebase Storage on Spark).
- `sync_outbox`: `id` (TEXT PK `${entity_type}:${entity_id}`), `entity_type`, `entity_id`, `operation` (`upsert` | `delete`), `updated_at`, `attempts` (INTEGER), `last_error`.
- `sync_meta`: `key` (TEXT PK), `value` (`synced_uid`, `last_pulled_at`, `last_synced_at`, `last_sync_error`).
- **Indexes:** `idx_expenses_date`, `idx_expenses_asset`, `idx_schedules_due`.

---

## 4. Non-Negotiable Business & Edge-Case Rules
1. **Repository Input Guards:** `createExpenseWithAssetSync` and `updateExpenseWithScheduleRecalc` enforce positive integer `amountMinor` and valid local `YYYY-MM-DD` `expenseDate` via `validateExpenseInput`.
2. **Backdated Service Logs:** Compute `next_due_date` from `expense.expense_date`, never `created_at`. Only advance `last_completed_on` / `next_due_date` / `next_due_km` when `!last_completed_on || expenseDate >= last_completed_on`.
3. **Edit & Delete Rollback:** `updateExpenseWithScheduleRecalc` and `deleteExpenseWithScheduleRecalc` recalculate affected schedules via `recalculateScheduleFromLedger` from the latest remaining linked expense, falling back to `assets.purchase_date` (or `null` for `next_due_date` on `recurring_time` if no purchase date exists). Deleted expense attachments are also removed from `Paths.document/receipts/`.
4. **Month-End Date Clamping:** `addMonthsClamped` (`src/utils/dates.ts`) clamps day-of-month to the last valid day of the target month (e.g., `2026-01-31` + 1m → `2026-02-28`, `2024-01-31` + 1m → `2024-02-29`).
5. **Odometer Guard:** UI prompts with an `Alert` if the entered reading is below `assets.current_odometer_km`; confirmed overrides pass `allowLowerOdometer: true`, otherwise `MAX(COALESCE(current_odometer_km, 0), ?)` preserves the higher reading.
6. **Notification Reconciliation & Snooze:**
   - Cancel existing IDs from `notification_ids_json` via `reconcileNotificationsForSchedule` before rescheduling.
   - Schedule date alerts at `09:00` local time on `next_due_date - lead_days` (honoring `snoozed_until` when later; falling back to `next_due_date` at `09:00` if the lead window passed without a snooze).
   - Trigger vehicle odometer proximity alerts when `0 < next_due_km - current_odometer_km <= 500`. Background `AppState` sweeps preserve pending `odometer_due` notifications instead of re-firing `+60s` alerts on every resume.
   - `getDueSoonSchedules` filters out actively snoozed schedules (`snoozed_until IS NULL OR snoozed_until <= todayStr`).
7. **Receipt Storage Bloat Protection:** Compress receipts to `1200px` width at `0.65` JPEG quality under `Paths.document/receipts/`.
8. **Backup Restore Integrity:** `restoreBackupFromJsonString` validates `schemaVersion === 1`, restores tables in FK order inside `withTransactionAsync` (resetting `notification_ids_json = '[]'`), and invokes `reconcileAllActiveSchedulesSweep()`.

---

## 5. Repository Structure & Implemented Modules
- **Types & Utilities:**
  - `src/types/models.ts`: `ScheduleKind`, `ExpenseType`, `MaintenanceScheduleRecord`.
  - `src/utils/dates.ts`: `getLocalDateStr`, `getLocalYearMonth`, `isValidIsoDate`, `parseLocalDate`, `addDaysToDateStr`, `getLocalDatePlusDays`, `addMonthsClamped`.
  - `src/utils/money.ts`: `formatInr`, `parseRupeesToMinor`.
  - `src/utils/scheduleMath.ts`: `computeNextDueDate`, `resolveScheduleTriggerDate`.
- **Constants & Database:**
  - `src/constants/assetTemplates.ts`: `ASSET_TEMPLATES` (8 presets).
  - `src/db/client.ts`: `getDb` (SQLite schema v1 + v2 sync migration).
  - `src/db/syncOutbox.ts`: `enqueueSyncOutbox` (transactional outbox enqueueing).
  - `src/db/seed.ts`: `SYSTEM_CATEGORIES`, `seedDefaultCategories`, `createAssetFromTemplate`.
  - `src/db/repositories/categoryRepo.ts`: `listCategories`, `createCategory`, `deleteCustomCategory` (all enqueue into `sync_outbox`).
  - `src/db/repositories/assetRepo.ts`: `listActiveAssets`, `getAssetDetailBundle`, `updateAssetDetails`, `archiveAsset`, `deactivateSchedule`, `getMonthlySpendSummary`, `getAssetsWithOwnershipStats`, `getDueSoonSchedules`, `createCustomSchedule`, `snoozeScheduleByDays`.
  - `src/db/repositories/expenseRepo.ts`: `listExpenses` (search + filter + pagination), `getMonthlyCategorySpend`, `getExpenseById`, `createExpenseWithAssetSync`, `updateExpenseWithScheduleRecalc`, `deleteExpenseWithScheduleRecalc`.
  - `src/db/repositories/scheduleRepo.ts`: `listActiveSchedules`, `sqliteNotificationStore`, `syncScheduleNotificationsById`, `syncAllActiveAssetSchedules`.
- **Services & Firebase Config:**
  - `firebase.json`, `.firebaserc` (`inaiyakanakku-expense`), `firestore.rules`, `firestore.indexes.json`, `.env.example`, `.env.local` (gitignored): Firebase Email/Password Auth + `(default)` Firestore database + owner-scoped security rules & schema validators deployed to `inaiyakanakku-expense`.
  - `metro.config.js` & `app.json`: `web.output: "single"` SPA mode, `.wasm` added to `resolver.assetExts`, `COEP: credentialless` / `COOP: same-origin` headers for `expo-sqlite` WebAssembly/SharedArrayBuffer support on web, and native identifiers (`ios.bundleIdentifier` & `android.package`: `com.inaiyakanakku.expensetracker`). Notification scheduling/listeners skip `Platform.OS === 'web'` and run non-blocking after DB ready.
  - `src/services/firebaseClient.ts`: `isFirebaseConfigured`, `getFirebaseApp`, `getFirebaseAuth`, `getFirestoreDb`.
  - `src/services/syncService.ts`: `syncNow`, `scheduleBackgroundSync`, `startSyncListeners`, `getSyncStatus`, `subscribeSyncStatus`, `signInWithEmail`, `signUpWithEmail`, `signOutFirebase`.
  - `src/services/notifications.ts`: `reconcileNotificationsForSchedule` (re-exports `computeNextDueDate`, `resolveScheduleTriggerDate`).
  - `src/services/reconcileSweep.ts`: `ensureNotificationChannelAndPermissions`, `reconcileUpcomingSchedulesSweep`, `reconcileAllActiveSchedulesSweep`.
  - `src/services/attachments.ts`: `compressAndStageReceipt`, `saveCompressedReceipt`, `deleteLocalReceiptFile`, `deleteAttachmentById`.
  - `src/services/exportService.ts`: `validateBackupPayload`, `exportFullBackupJson`, `exportExpensesCsv`, `restoreBackupFromJsonString`, `pickAndRestoreBackupJson`, `exportAssetServiceReportPdf`.
- **Screens (`src/app/`):**
  - `_layout.tsx`: Boot DB init, category seed, 90-day notification sweep, cold/warm notification deep linking to `/expense/add`, Stack routes.
  - `(tabs)/_layout.tsx`: Tabs for `index` (`Ledger`), `assets` (`Assets`), `insights` (`Insights`), using `useSafeAreaInsets` so tab labels clear edge-to-edge system navigation bars.
  - `(tabs)/index.tsx`: Monthly spend summary (`All Spend` / `Assets Only`), horizontal `Due Soon` strip, search bar, paginated recent expenses (`Load More`), `+ Add Expense` FAB.
  - `(tabs)/assets.tsx`: Active assets list with warranty badges, running spend, total ownership cost, next due date.
  - `(tabs)/insights.tsx`: Repair-vs-replace watch (`>= 40%`), monthly category spend bars, 45-day reminders queue, Cloud Sync card (Firebase Auth + online/offline + pending count + `Sync Now`), and Data & Backup actions (`Export JSON Backup`, `Export CSV Ledger`, `Restore Backup`).
  - `expense/add.tsx`: Add, edit (`expenseId`), and delete expense modal; defaults category to `cat_service_repairs` when opened with `preselectedAssetId` or `preselectedScheduleId`; inline `+ Category` creator; camera/library receipt picker & preview; asset & schedule linking; odometer guard; safe-area bottom action bar.
  - `asset/new.tsx`: Preset-driven asset creation with live maintenance preview, auto-calculated `warrantyExpiresOn`, and safe-area bottom action bar.
  - `asset/edit.tsx`: Edit asset details, warranty, odometer, and service vendor contact with safe-area bottom action bar.
  - `asset/[id].tsx`: Ownership metrics grid, `Edit` / `Archive` actions, `tel:` service contact link, `Export Service Report (PDF)`, active schedules (`Log Expense & Reset`, `Snooze 7d`, `Remove`, `+ Custom Schedule`), tappable expense timeline with receipt thumbnails, and safe-area bottom action bar.
  - `asset/schedule-new.tsx`: Custom schedule modal (`recurring_time`, `recurring_odometer`, `fixed_date`) with safe-area bottom action bar.
  - `+html.tsx`, `+not-found.tsx`: Web root & fallback route.
- **Tests (`src/__tests__/`):**
  - `datesAndMoney.test.ts`: Month-end clamping, strict calendar date validation, local date arithmetic, integer paise INR formatting/parsing, due date/trigger resolution, and template coverage.
  - `expenseRepo.test.ts`: In-memory `node:sqlite` integration tests for minor-unit/date validation, backdated service logs, edit/delete schedule rollback, odometer confirmation override, snooze filtering, and `sync_outbox` enqueueing.
  - `syncService.test.ts`: Offline queuing, online push, remote delta pull, and delete tombstone tests with mocked Firestore & NetInfo.
  - `notifications.test.ts`: Notification cancellation/rescheduling and odometer proximity non-spam checks.
  - `addExpenseScreen.test.tsx`: `@testing-library/react-native` UI flow tests for 2-tap minor-unit saving, inline `+ Category` creation, and lower-odometer confirmation alerts.
  - `screens.test.tsx`: `@testing-library/react-native` UI integration tests for `HomeDashboardScreen`, `AssetsHubScreen`, `AssetDetailScreen`, and `InsightsScreen`.

---

## 6. Deferred / Future Roadmap
- Household sharing (`household_id`), monthly budget cap, cloud receipt photo storage (Firebase Storage on Blaze), and automated merchant/SMS suggestions.
