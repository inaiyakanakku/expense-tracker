# Design: Streamline SpendCare v3

## Architecture Decisions
1. **Automatic Receipt Metadata Sync inside `syncNow()`**
   - At the end of a successful `syncNow()` push/pull cycle (when signed in and online), call `syncPendingReceiptMetadata()` inside a guarded `try/catch` so a single attachment error never fails core ledger sync.
   - Surface `pendingReceipts` count (optional) in `SyncStatus` or keep the existing return shape backward-compatible while logging pushed attachment count cleanly.

2. **Shared Smart Fill Reuse on Asset Forms**
   - Reuse the existing pure `parseExpenseOrWarrantyText()` helper from `src/utils/smartParser.ts` in `src/app/asset/new.tsx` and `src/app/asset/edit.tsx`.
   - Extract a lightweight collapsible Smart Fill UI or reuse the same clean pattern: paste invoice/warranty text → populate `purchasePrice`, `purchaseDate`, and `warrantyExpiresOn` (only overwriting fields where the parser returned a non-null match).

3. **Reactive Dark Mode Styling**
   - Replace static `colors.surface`, `colors.border`, `colors.text`, `colors.surfaceMuted`, and `colors.textMuted` in `expense/add.tsx`'s `smartBox` and `asset/[id].tsx`'s `fuelCard` with reactive `themeColors` from `useAppTheme()`.

4. **Household Visibility in Insights**
   - Subscribe to `subscribeHouseholdInfo()` inside `src/app/(tabs)/insights.tsx` and show a compact pill inside the Cloud Sync & Account card (`Household: <name> · <inviteCode>` or `Set up Family Sharing →` linking to `/settings`).

5. **OpenSpec Hygiene**
   - Archive completed changes (`user-settings-and-theme`, `appliance-warranty-and-service-hub`) once verified, and sync delta specs from `streamline-spendcare-v3` after implementation.
