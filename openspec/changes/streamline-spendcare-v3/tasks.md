# Tasks: Streamline SpendCare v3

## 1. Sync & Cloud Polish
- [x] 1.1 Invoke `syncPendingReceiptMetadata()` inside `syncNow()` (`src/services/syncService.ts`) guarded by `try/catch` so receipt metadata auto-syncs when online and signed in.
- [x] 1.2 Add a unit test verifying `syncNow()` invokes receipt metadata sync without blocking core ledger sync on errors.

## 2. Smart Fill & Theme Consistency
- [ ] 2.1 Add a collapsible Warranty / Invoice Smart Fill box to `src/app/asset/new.tsx` and `src/app/asset/edit.tsx` powered by `parseExpenseOrWarrantyText()`.
- [ ] 2.2 Update `smartBox` (`src/app/expense/add.tsx`) and `fuelCard` (`src/app/asset/[id].tsx`) to use reactive `themeColors` from `useAppTheme()` so Dark Mode renders cleanly.

## 3. Household Discoverability & Validation
- [ ] 3.1 Display a compact Household Sharing status row in the Cloud Sync card on `src/app/(tabs)/insights.tsx` linking to `/settings`.
- [ ] 3.2 Run `npx tsc --noEmit`, `npx expo lint`, `npm test`, and `npm run web:build` and confirm zero errors.

## 4. OpenSpec Hygiene & KB Sync
- [ ] 4.1 Archive completed changes (`user-settings-and-theme`, `appliance-warranty-and-service-hub`) and update `KB.md` to reflect the streamlined flows.
