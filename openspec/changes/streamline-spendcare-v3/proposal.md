# Proposal: Streamline SpendCare v3 & Close Remaining Gaps

## Why
SpendCare now includes schema v3 features (fuel efficiency `km/L`, offline SMS/bill/warranty parsing, household sharing invite codes, and Spark-safe receipt metadata sync) alongside SpendCare branding and 4-second auto-dismissing feedback banners. A few gaps remain that make the experience feel stitched-together instead of seamless:

1. **Receipt metadata only syncs manually:** `syncPendingReceiptMetadata()` is wired to a button in Settings, but `syncNow()` does not invoke it automatically during online/background sync.
2. **Warranty Smart Fill is missing on Asset forms:** `parseExpenseOrWarrantyText()` already extracts `warrantyExpiresOn`, `amountMinor`, and `expenseDate`, yet only `expense/add.tsx` exposes it — `asset/new.tsx` and `asset/edit.tsx` still require typing warranty dates manually.
3. **Dark mode inconsistencies on new panels:** The new `smartBox` panel in `expense/add.tsx` and `fuelCard` in `asset/[id].tsx` reference static light `colors.*` tokens instead of reactive `useAppTheme().colors`.
4. **Household status visibility & OpenSpec drift:** Two completed changes (`user-settings-and-theme`, `appliance-warranty-and-service-hub`) remain unarchived, and main `openspec/specs/` does not yet reflect the v3 features.

## What Changes
- **Auto-sync receipt metadata** inside `syncNow()` so pending `expense_attachments` sync whenever the user is online and signed in.
- **Add Warranty Smart Fill** to `asset/new.tsx` and `asset/edit.tsx` so users can paste an invoice/warranty text snippet and auto-fill purchase price, purchase date, and warranty expiry.
- **Fix dark-mode theme binding** on `smartBox` (`expense/add.tsx`) and `fuelCard` (`asset/[id].tsx`) using reactive `useAppTheme().colors`.
- **Add Household Invite quick-share / status badge** on `insights.tsx` (linking to `/settings`) so family sharing status is visible without digging into Settings.
- **Archive completed OpenSpec changes** and keep `openspec/specs/` synchronized with SpendCare v3.

## Impact
- **Affected Files:** `src/services/syncService.ts`, `src/app/expense/add.tsx`, `src/app/asset/[id].tsx`, `src/app/asset/new.tsx`, `src/app/asset/edit.tsx`, `src/app/(tabs)/insights.tsx`, `src/__tests__/`, `KB.md`.
- **Breaking Changes:** None (SQLite stays on `PRAGMA user_version = 3`).
