# Knowledge Base: Unified Expense & Asset Maintenance Ledger

> **Living Document:** Keep this file updated whenever features, schema, files, permissions, or business rules are added or changed.

---

## 1. Product Vision & Core Principles
- **Goal:** A mobile-first, offline-first personal & household app combining **everyday expense tracking** with **vehicle & appliance maintenance/renewal reminders** and **Total Cost of Ownership (TCO)** analytics.
- **3-Second Logging Rule:** General expense entry (`amount` + `category` + `Save`) must stay fast. Asset linking, schedule resets, odometer readings, and bill photos are optional.
- **Default Locale & Currency:** Defaults to India (`INR`, `₹`) and supports user-selectable display currencies (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`) persisted locally in `sync_meta` (`preferred_currency`) and synced via Firebase `/users/{uid}`. All amounts stay stored as integer minor units (`amount_minor`, `purchase_price_minor` in 1/100ths, e.g., `120.50` → `12050`).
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
  - `firebase` + `@react-native-async-storage/async-storage` + `@react-native-community/netinfo` + `@react-native-google-signin/google-signin`: Offline-first cloud sync via Firebase Auth (Email/Password + Google Sign-In via native `@react-native-google-signin/google-signin` on Android/iOS and `signInWithPopup` on Web) and Cloud Firestore (`users/{uid}` profile + `categories|assets|schedules|expenses`).
- **Permissions (`app.json`):**
  - iOS: `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`.
  - Android: `CAMERA`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `SCHEDULE_EXACT_ALARM`.

---

## 3. Database Schema Contracts (`PRAGMA user_version = 6`)
Defined in `src/db/client.ts`:
- `categories`: `id` (TEXT PK), `name` (TEXT), `icon` (TEXT), `is_system` (INTEGER 0/1), `updated_at` (TEXT).
- `assets`: `id` (TEXT PK), `name` (TEXT), `asset_type` (TEXT: `vehicle_2w` | `vehicle_4w` | `split_ac` | `ro_purifier` | `washing_machine` | `inverter_battery` | `refrigerator` | `custom_asset`), `brand`, `model`, `identifier_code`, `purchase_date`, `purchase_price_minor` (INTEGER), `warranty_expires_on`, `current_odometer_km` (INTEGER), `service_vendor_name`, `service_vendor_phone`, `household_id` (TEXT, nullable), `is_archived` (INTEGER), `created_at`, `updated_at` (TEXT).
- `maintenance_schedules`: `id` (TEXT PK), `asset_id` (TEXT FK → `assets.id` ON DELETE CASCADE), `title`, `schedule_kind` (`recurring_time` | `recurring_odometer` | `fixed_date`), `interval_months` (INTEGER), `interval_km` (INTEGER), `fixed_due_date`, `lead_days` (INTEGER), `last_completed_on`, `last_odometer_km` (INTEGER), `next_due_date`, `next_due_km` (INTEGER), `snoozed_until`, `notification_ids_json` (TEXT JSON array), `is_active` (INTEGER), `updated_at` (TEXT).
- `expenses`: `id` (TEXT PK), `category_id` (TEXT FK → `categories.id` ON DELETE SET NULL), `asset_id` (TEXT FK → `assets.id` ON DELETE SET NULL), `schedule_id` (TEXT FK → `maintenance_schedules.id` ON DELETE SET NULL), `amount_minor` (INTEGER), `expense_date` (`YYYY-MM-DD`), `expense_type` (`general` | `routine_service` | `repair` | `fuel` | `insurance_amc`), `payment_method`, `odometer_km` (INTEGER), `fuel_liters_ml` (INTEGER, nullable), `household_id` (TEXT, nullable), `merchant_name`, `notes`, `created_at`, `updated_at` (TEXT).
- `expense_attachments`: `id` (TEXT PK), `expense_id` (TEXT FK → `expenses.id` ON DELETE CASCADE), `asset_id` (TEXT FK → `assets.id` ON DELETE CASCADE), `local_uri`, `mime_type`, `remote_url` (TEXT, nullable), `sync_status` (`local` | `pending` | `synced` | `failed`), `created_at`, `updated_at` (TEXT).
- `recurring_bills`: `id` (TEXT PK), `title` (TEXT), `amount_minor` (INTEGER), `interval_months` (INTEGER), `next_due_date` (`YYYY-MM-DD`), `category_id` (TEXT FK → `categories.id`), `bill_kind` (`emi` | `class_fee` | `utility_bill` | `chit_gold` | `subscription` | `fixed`), `total_installments` (INTEGER, nullable), `paid_installments` (INTEGER), `notes`, `is_active` (INTEGER), `updated_at` (TEXT).
- `income_entries`: `id` (TEXT PK), `source_name`, `source_type` (`salary` | `freelance` | `investment` | `friend_repayment` | `other`), `amount_minor` (INTEGER), `received_date` (`YYYY-MM-DD`), `linked_receivable_id`, `notes`, `created_at`, `updated_at` (TEXT).
- `receivables` & `receivable_payments`: Friend lump-sum loans (`loan`) and credit-card EMIs (`card_emi`) with partial repayment history (`collected_minor`, `principal_minor`, `monthly_emi_minor`, `total_months`, `paid_months`, `next_due_date`, `is_settled`). Collected payments atomically credit `income_entries` as `friend_repayment`.
- `split_groups`, `split_group_members`, `expense_splits`, `split_participants`: Reusable split groups with saved rosters, snapshot-isolated per-expense splits using exact integer remainder distribution (`totalMinor % count`), `is_app_user`/`invite_status`/`settlement_status` tracking, and `linked_income_id` FK → `income_entries.id` (Phases 1–3 implemented).
- `sync_outbox`: `id` (TEXT PK `${entity_type}:${entity_id}`), `entity_type`, `entity_id`, `operation` (`upsert` | `delete`), `updated_at`, `attempts` (INTEGER), `last_error`.
- `sync_meta`: `key` (TEXT PK), `value` (`synced_uid`, `last_pulled_at`, `last_synced_at`, `last_sync_error`, `preferred_currency`, `preferred_theme`, `profile_name`, `profile_mobile`, `profile_email`, `profile_city`, `profile_local_avatar_uri`, `profile_photo_url`, `profile_auth_provider`, `profile_upi_vpa`).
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
  - `src/theme/presets.ts`: 15 curated themes (3 categories × 5 themes) each with complete `light` and `dark` `SemanticThemeColors` (`background`, `surface`, `card`, `textPrimary`, `textSecondary`, `primary`, `border`, `income`, `expense`), consistent signature `primary` accent across both modes, and reactive preset store.
  - `src/services/themePreference.ts`: Persists/loads `preferred_theme_preset` in `sync_meta`.
  - `src/theme/tokens.ts`: Centralized design tokens (`lightColors`, `darkColors`, `colors`, `ThemeMode`, `getElevationStyle` returning shadows in light mode and subtle borders in dark mode, `getAppThemeMode`, `setAppThemeMode`, `subscribeAppTheme`, `spacing`, `radii`, `shadows`, `tabularNums`).
  - `src/constants/uiIcons.ts`: `getAssetTypeIcon`, `getCategoryIcon` (`@expo/vector-icons/Ionicons` mappings).
  - `src/types/models.ts`: `ScheduleKind`, `ExpenseType`, `MaintenanceScheduleRecord`.
  - `src/constants/currencies.ts`: `SUPPORTED_CURRENCIES` (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`), `DEFAULT_CURRENCY`, `getCurrencyConfig`, `normalizeCurrencyCode`.
  - `src/hooks/useCurrency.ts`: `useCurrency` reactive hook subscribing to active currency changes.
  - `src/hooks/useAppTheme.ts`: `useAppTheme` reactive hook resolving `system` | `light` | `dark` into `lightColors` or `darkColors`.
  - `src/utils/dates.ts`: `getLocalDateStr`, `getLocalYearMonth`, `shiftYearMonth`, `formatYearMonthLabel`, `isValidIsoDate`, `parseLocalDate`, `addDaysToDateStr`, `getLocalDatePlusDays`, `addMonthsClamped`, `getDueStatus`.
  - `src/utils/money.ts`: `formatMoney`, `formatInr` (active-currency aware), `parseAmountToMinor`, `parseRupeesToMinor`, `setActiveCurrencyCode`, `getActiveCurrencyCode`.
  - `src/utils/authErrors.ts`: `formatAuthError` (maps Firebase Auth codes to user-facing messages).
  - `src/utils/validation.ts`: Shared form validators (`validateEmail`, `validatePassword`, `validateMobile`, `validateBoundedText`, `validateIsoDateField`, `validateIntegerField`, `validateAmountField`).
  - `src/components/SmartFillCard.tsx`: Reusable dark-mode-aware collapsible SMS / invoice / warranty text auto-fill card (`asset/new.tsx`, `asset/edit.tsx`).
  - `src/services/budgetService.ts`: `getMonthlyBudgetMinor`, `setMonthlyBudgetMinor`, `subscribeMonthlyBudget`, `evaluateBudgetStatus` (stored in `sync_meta` under `monthly_budget_minor`).
  - `src/utils/splitMath.ts`: `calculateEqualShares`, `resolveDraftParticipants`, `computeSplitSummary`.
  - `src/utils/upiApps.ts`: `buildUpiQuery`, `buildUpiDeepLink`, `getAvailableUpiApps`, `launchUpiApp`, `isValidUpiVpa`, `UPI_APP_OPTIONS`.
  - `plugins/withAndroidUpiQueries.js`: Expo Android config plugin adding `<queries>` intents for UPI apps (registered in `app.json` alongside iOS `LSApplicationQueriesSchemes`).
  - `src/db/repositories/splitGroupRepo.ts`: `normalizePhone`, `listSplitGroupsWithCounts`, `getSplitGroupMembers`, `createSplitGroup`, `addOrUpdateGroupMember`, `removeGroupMember`, `linkGroupMemberToAppUser`, `archiveSplitGroup`.
  - `src/services/upiPreferences.ts`: `getProfileUpiVpa`, `setProfileUpiVpa` (persists payer's default UPI ID in `sync_meta` under `profile_upi_vpa`).
  - `src/app/split/[id].tsx`: Split Detail screen with summary header (`Total`, `Paid`, `Unpaid`, `Pending`), filter chips (`All`, `Unpaid`, `Paid`, `On App`, `Not on App`), participant rows (`App User` vs `Not on App` badge, `payer_self` never shows Pay/Mark Paid), `Invite` (`Share.share`), `Pay via UPI` (INR & Android/iOS picker modal with `AppState` `'active'` confirmation prompt before calling `markParticipantPaid`; Web copyable UPI fallback), manual `Mark Paid` modal (`upi | cash | card | bank | other`), and `Undo` (`undoParticipantPaid`).
  - `src/db/repositories/splitRepo.ts`: `createSplitForExpenseInTx`, `createSplitForExpense`, `getSplitDetail`, `getSplitByExpenseId`, `listSplitsSummary`, `markParticipantPaid`, `undoParticipantPaid`, `deleteSplitLinkedRepaymentsForExpense`, `syncSplitTotalForExpenseEdit`.
  - `src/__tests__/splitMath.test.ts` & `src/__tests__/splitRepo.test.ts`: Unit & in-memory `node:sqlite` integration tests for remainder math, phone normalization, UPI query building, snapshot isolation, income crediting/rollback, and `sync_outbox` enqueueing.
  - `src/db/repositories/recurringRepo.ts`: `listRecurringBills`, `getMonthlyFixedCommitmentTotal`, `createRecurringBill`, `markRecurringBillPaid` (logs expense + increments `paid_installments` + advances `next_due_date` + auto-completes finite EMIs), `deleteRecurringBill`.
  - `src/db/repositories/incomeRepo.ts`: `listIncomeEntries`, `getMonthlyIncomeTotal`, `createIncomeEntry`, `deleteIncomeEntry`.
  - `src/db/repositories/receivableRepo.ts`: `listReceivables`, `getReceivableSummary`, `createReceivable`, `recordReceivablePayment` (transactional partial payments + auto `friend_repayment` income entry), `getPaymentsForReceivable`, `deleteReceivable`.
  - `src/app/(tabs)/plan.tsx`: Streamlined `Plan` tab combining Monthly Cashflow hero card (`Income`, `Spent`, `Net`, `Fixed/mo`), **Fixed & EMIs**, and **Income**.
  - `src/app/(tabs)/splits.tsx`: Dedicated `Splits` tab for **Split Bills** (linking to `/split/[id]`), **Groups** (create reusable groups & archive), and **Friends & Dues** (partial lump-sum loans + friend credit-card EMIs auto-credited as `friend_repayment` income).
  - `src/components/FormErrorBanner.tsx`: Shared inline alert banner rendered across all form screens (works on both Web and Native).
  - `src/utils/fuelMetrics.ts`: `computeFuelEfficiency`, `parseFuelLitersToMl`, `formatFuelLiters` (integer-mL fuel tracking, km/L trends, and cost/km).
  - `src/utils/smartParser.ts`: `parseExpenseOrWarrantyText` (offline-first SMS/bill/fuel-slip/warranty text parser).
  - `src/services/householdService.ts`: `createHousehold`, `joinHouseholdByCode`, `leaveHousehold`, `getHouseholdInfo`, `subscribeHouseholdInfo`, `generateInviteCode`, `isValidInviteCode`.
  - `src/services/receiptSync.ts`: `getReceiptSyncSummary`, `syncPendingReceiptMetadata` (Spark-compatible Firestore attachment metadata sync under `users/{uid}/attachments/{id}`).
  - `src/utils/scheduleMath.ts`: `computeNextDueDate`, `resolveScheduleTriggerDate`.
- **Constants & Database:**
  - `src/constants/assetTemplates.ts`: `ASSET_TEMPLATES` (8 presets).
  - `src/db/client.ts`: `getDb` (SQLite schema v1 + v2 sync migration, plus web OPFS `createSyncAccessHandle` retry, `pagehide`/`beforeunload` close cleanup, and optional `:memory:` fallback).
  - `src/db/syncOutbox.ts`: `enqueueSyncOutbox` (transactional outbox enqueueing).
  - `src/db/seed.ts`: `SYSTEM_CATEGORIES`, `seedDefaultCategories`, `createAssetFromTemplate`.
  - `src/db/repositories/categoryRepo.ts`: `listCategories`, `createCategory`, `deleteCustomCategory` (all enqueue into `sync_outbox`).
  - `src/db/repositories/assetRepo.ts`: `listActiveAssets`, `getAssetDetailBundle`, `syncWarrantyScheduleForAsset`, `updateAssetDetails`, `archiveAsset`, `deactivateSchedule`, `getMonthlySpendSummary`, `getAssetsWithOwnershipStats`, `getDueSoonSchedules`, `createCustomSchedule`, `snoozeScheduleByDays`, `markScheduleServiced`.
  - `src/db/repositories/expenseRepo.ts`: `listExpenses` (search + filter + pagination), `getMonthlyCategorySpend`, `getExpenseById`, `createExpenseWithAssetSync`, `updateExpenseWithScheduleRecalc`, `deleteExpenseWithScheduleRecalc`.
  - `src/db/repositories/scheduleRepo.ts`: `listActiveSchedules`, `sqliteNotificationStore`, `syncScheduleNotificationsById`, `syncAllActiveAssetSchedules`.
- **Services & Firebase Config:**
  - `firebase.json`, `.firebaserc` (`inaiyakanakku-expense`), `firestore.rules`, `firestore.indexes.json`, `.env.example`, `.env.local` (gitignored): Firebase Email/Password + Google Sign-In Auth (`Web` + `Android` apps configured in `inaiyakanakku-expense`) + `(default)` Firestore database + owner-scoped security rules validating `/users/{uid}` profile (`name`, `mobile`, `email`, `currency`, `photoUrl`, `authProvider`, `updatedAt`) and all sync collections.
  - `metro.config.js`, `scripts/serve-web.mjs`, & `app.json`: `web.output: "single"` SPA mode, `.wasm` added to `resolver.assetExts`, `COEP: credentialless` / `COOP: same-origin` headers for `expo-sqlite` WebAssembly/SharedArrayBuffer support on both Metro dev (`npm run web`) and production localhost builds (`npm run web:build` + `npm run web:serve`), `@react-native-google-signin/google-signin` plugin (`iosUrlScheme`), and native identifiers (`ios.bundleIdentifier` & `android.package`: `com.inaiyakanakku.expensetracker`). Notification scheduling/listeners skip `Platform.OS === 'web'` and run non-blocking after DB ready.
  - `src/services/firebaseClient.ts`: `isFirebaseConfigured`, `isGoogleSignInConfigured`, `getGoogleWebClientId`, `getFirebaseApp`, `getFirebaseAuth`, `getFirestoreDb`.
  - `src/services/syncService.ts`: `syncNow`, `scheduleBackgroundSync`, `startSyncListeners`, `getSyncStatus`, `subscribeSyncStatus`, `loadSavedCurrencyPreference`, `loadSavedThemePreference`, `updateUserProfile`, `signInWithEmail`, `signUpWithProfile`, `signUpWithEmail`, `signInWithGoogle`, `signOutFirebase` (registers normalized phone hashes in `/phoneIndex/{phoneHash}` on signup/profile update).
  - `src/services/phoneAuth.ts`: Phone OTP login service (`normalizePhoneToE164`, `hashPhoneKey`, `registerPhoneInIndex`, `checkPhoneRegistered`, `requestPhoneOtp`, `verifyPhoneOtp`). Verifies the SHA-256 phone hash exists in Firestore `/phoneIndex/{phoneHash}` before calling Firebase Phone Auth (`RecaptchaVerifier` + `signInWithPhoneNumber` on Web; returns `native_unavailable` guidance on Android/iOS until `@react-native-firebase/auth` / Blaze SMS is enabled).
  - `src/app/auth/phone-login.tsx`: Full-screen 2-step Phone Number → DB match check → 6-digit OTP verify screen with 30s resend countdown.
  - `src/__tests__/phoneAuth.test.ts`: Unit tests for E.164 normalization, DB-match gate blocking SMS for unregistered numbers, web OTP send/verify, and native guidance.
  - `src/services/notifications.ts`: `reconcileNotificationsForSchedule` (re-exports `computeNextDueDate`, `resolveScheduleTriggerDate`).
  - `src/services/reconcileSweep.ts`: `ensureNotificationChannelAndPermissions`, `reconcileUpcomingSchedulesSweep`, `reconcileAllActiveSchedulesSweep`.
  - `src/services/attachments.ts`: `compressAndStageReceipt`, `saveCompressedReceipt`, `deleteLocalReceiptFile`, `deleteAttachmentById`, `saveCompressedAvatar`, `deleteLocalAvatarFile`.
  - `src/services/exportService.ts`: `validateBackupPayload`, `exportFullBackupJson`, `exportExpensesCsv`, `restoreBackupFromJsonString`, `pickAndRestoreBackupJson`, `exportAssetServiceReportPdf`.
- **Screens (`src/app/`):**
  - `_layout.tsx`: Boot DB init, category seed, saved currency & theme preference restore, **mandatory Firebase Auth gate** (`onAuthStateChanged` redirects unauthenticated users to `/auth/sign-in` and prevents entering the app without an account; authenticated users on auth routes redirect to `/(tabs)`), 90-day notification sweep, cold/warm notification deep linking (gated to signed-in users), Stack routes (including full-screen `/auth/sign-in`, `/auth/sign-up`, and modal `/settings`).
  - `settings.tsx`: Dedicated Settings modal screen for App Theme (`System` / `Light` / `Dark`), Theme Palette select box (15 presets), local Profile Photo upload/removal, Personal Info (`name`, `mobile`, `city`, `email`, `currency`), **Default UPI ID (VPA)** (`profile_upi_vpa`), Monthly Budget Cap, Household & Family Sharing, **Cloud Sync (Firebase)** (`Sync Now`, online/offline + pending count), **Data & Backup** (`Export JSON Backup`, `Export CSV Ledger`, `Restore Backup`), Receipt Cloud Sync, and Account sign-in/out actions.
  - `auth/sign-in.tsx`: Dedicated Sign In modal screen supporting Email/Password login, `Continue with Google`, password visibility toggle, and navigation to Sign Up.
  - `auth/sign-up.tsx`: Dedicated Sign Up modal screen with Full Name, Mobile Number, Email, Password, Preferred Currency selector (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`), and `Sign Up with Google`.
  - `(tabs)/_layout.tsx`: 4-tab bar showing `index` (`Ledger`), `plan` (`Plan`), `assets` (`Assets`), and `insights` (`Insights`). `splits` (`Splits & Dues`) is hidden from the tab bar (`href: null`) and opened via the **Splits & Dues** banner on `Ledger` and `To Collect →` link on `Plan`. Uses a `44×44` header brand logo (`64 + insets.top` header height), Settings gear button, `useSafeAreaInsets`, and `useAppTheme`.
  - `(tabs)/index.tsx`: Monthly spend summary (`All Spend` / `Assets Only` + budget bar), compact **Splits & Dues** banner (showing pending collectible total → `/(tabs)/splits`), conditional horizontal `Due Soon` strip (hidden when empty), search bar, paginated recent expenses (`Load More`), `+ Add Expense` FAB, reactive currency formatting.
  - `(tabs)/assets.tsx`: Active assets list with `All` / `Appliances` / `Vehicles` / `Warranty Expiring` filters, warranty badges, running spend, total ownership cost, next due date, reactive currency formatting.
  - `(tabs)/insights.tsx`: Financial overview & analytics dashboard with Balance/Cashflow hero card (`Balance Left With You`, `Income`, `Spent`, `Fixed/mo`, Income-vs-Spent chart, Budget bar), **Collections & Splits** overview card (pending/collected progress bar, Split Bills & Friends/Loans stats → `/(tabs)/splits`), **Expense Mix** stacked bar (General vs Assets), monthly category spend bars, Repair-vs-Replace watch (`>= 40%`), 45-day reminders queue, and a link card to Settings for Cloud Sync, Data & Backup.
  - `expense/add.tsx`: Add, edit (`expenseId`), and delete expense modal; defaults category to `cat_service_repairs` when opened with `preselectedAssetId` or `preselectedScheduleId`; inline `+ Category` creator; camera/library receipt picker & preview; asset & schedule linking; odometer guard; collapsed `Split with others` section (select saved group or add ad-hoc participants, per-member include/exclude chips, live equal-share preview, atomic save via `createSplitForExpenseInTx`; shows `View Split Details` link when editing an existing split expense); safe-area bottom action bar.
  - `asset/new.tsx`: Preset-driven asset creation with live maintenance preview, auto-calculated `warrantyExpiresOn`, and safe-area bottom action bar.
  - `asset/edit.tsx`: Edit asset details, warranty, odometer, and service vendor contact with safe-area bottom action bar.
  - `asset/[id].tsx`: Ownership metrics grid, `Edit` / `Archive` actions, `tel:` service contact link, `Export Service Report (PDF)`, active schedules (`Log Expense & Reset`, `Mark Serviced`, `Snooze 7d`, `Remove`, `+ Custom Schedule`, overdue/due-soon pills), tappable expense timeline with receipt thumbnails, and safe-area bottom action bar.
  - `asset/schedule-new.tsx`: Custom schedule modal (`recurring_time`, `recurring_odometer`, `fixed_date`) with safe-area bottom action bar.
  - `+html.tsx`, `+not-found.tsx`: Web root & fallback route.
- **Spec-Driven Tooling (`openspec/` & `.agents/skills/`):**
  - `openspec/config.yaml`: Initialized with `schema: spec-driven` and `skillsScope: project` via OpenSpec `2.4.1` for `antigravity`, alongside `openspec/changes/` and `.agents/skills/openspec*`.
  - `openspec/specs/`: Baseline specifications for `expense-ledger` (5 requirements), `asset-maintenance` (6 requirements), `offline-firebase-sync` (4 requirements), and `auth-and-currency` (4 requirements).
- **Tests (`src/__tests__/`):**
  - `datesAndMoney.test.ts`: Month-end clamping, strict calendar date validation, local date arithmetic, integer minor-unit formatting/parsing across currencies (`INR`, `USD`, `EUR`, `GBP`), due date/trigger resolution, and template coverage.
  - `validation.test.ts`: Unit tests for shared form validators (`validateEmail`, `validatePassword`, `validateMobile`, `validateIsoDateField`, `validateIntegerField`, `validateAmountField`).
  - `expenseRepo.test.ts`: In-memory `node:sqlite` integration tests for minor-unit/date validation, backdated service logs, edit/delete schedule rollback, odometer confirmation override, snooze filtering, and `sync_outbox` enqueueing.
  - `syncService.test.ts`: Offline queuing, online push, remote delta pull, delete tombstone, email profile registration (`signUpWithProfile`), Google Sign-In (`signInWithGoogle`), and `updateUserProfile` tests with mocked Firestore, Auth, GoogleSignin, & NetInfo.
  - `notifications.test.ts`: Notification cancellation/rescheduling and odometer proximity non-spam checks.
  - `theme.test.ts`: Theme normalization, subscriber notifications, light/dark palettes, and `saveCompressedAvatar`/`deleteLocalAvatarFile` tests.
  - `settingsScreen.test.tsx`: `@testing-library/react-native` tests for theme switching, avatar upload, and saving personal info on `SettingsScreen`.
  - `authScreens.test.tsx`: `@testing-library/react-native` tests for `SignInScreen` (Email + Google + Sign-Up route) and `SignUpScreen` (Name, Mobile, Email, Password, Currency + Google Sign-Up).
  - `addExpenseScreen.test.tsx`: `@testing-library/react-native` UI flow tests for 2-tap minor-unit saving, inline `+ Category` creation, and lower-odometer confirmation alerts.
  - `screens.test.tsx`: `@testing-library/react-native` UI integration tests for `HomeDashboardScreen`, `AssetsHubScreen`, `AssetDetailScreen`, and `InsightsScreen`.

  - `src/__tests__/planRepos.test.ts`: In-memory `node:sqlite` tests for finite-tenure EMIs, partial friend loan repayments (`10000 -> 2000 -> 6000 -> 2000`), friend card EMI monthly rollover, and automatic `friend_repayment` income crediting.
  - `src/__tests__/competitorFeatures.test.ts`: Unit tests for fuel efficiency `km/L` math, offline SMS/bill/warranty parser, and household invite codes.

---

## 6. Deferred / Future Roadmap
- Live multi-device Firestore snapshot listeners for shared household edits and binary receipt photo upload when upgrading Firebase from Spark to Blaze Storage.
