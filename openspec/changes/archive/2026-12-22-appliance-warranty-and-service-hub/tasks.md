# Tasks

## 1. Warranty Expiry Scheduling & Due Status Helpers

- [x] 1.1 Add `getDueStatus(nextDueDate, todayStr)` helper in `src/utils/dates.ts` returning status (`overdue`, `due_today`, `due_soon`, `upcoming`) and formatted labels (`Overdue by Xd`, `Due today`, `Due in Xd`), plus unit tests in `src/__tests__/datesAndMoney.test.ts` (`npm test -- datesAndMoney`).
- [x] 1.2 Add `syncWarrantyScheduleForAsset()` in `src/db/repositories/assetRepo.ts` and invoke it from `createAssetFromTemplate()` (`src/db/seed.ts`) and `updateAssetDetails()` (`src/db/repositories/assetRepo.ts`) to create, update, or deactivate a `fixed_date` `Warranty Expiry` schedule (`lead_days = 30`) and enqueue into `sync_outbox`; verify with integration tests in `src/__tests__/expenseRepo.test.ts` (`npm test -- expenseRepo`).

## 2. Zero-Cost Warranty Service Completion

- [x] 2.1 Implement `markScheduleServiced(scheduleId, completedOn, odometerKm?)` in `src/db/repositories/assetRepo.ts` inside `withTransactionAsync` to advance `last_completed_on`, `next_due_date`, and `next_due_km`, clear `snoozed_until`, enqueue `sync_outbox`, and reconcile notifications; verify with `node:sqlite` tests in `src/__tests__/expenseRepo.test.ts` (`npm test -- expenseRepo`).
- [x] 2.2 Add a `Mark Serviced` action button on schedule cards in `src/app/asset/[id].tsx` wired to `markScheduleServiced()`, and verify with React Native Testing Library assertions in `src/__tests__/screens.test.tsx` (`npm test -- screens`).

## 3. Overdue Badges & Assets Hub Filtering UI

- [x] 3.1 Display `Overdue by Xd` / `Due today` / `Due in Xd` status pills using `getDueStatus()` across `src/app/(tabs)/index.tsx` (Due Soon strip), `src/app/asset/[id].tsx` (schedule cards), and `src/app/(tabs)/insights.tsx` (Upcoming Reminders queue); verify via `src/__tests__/screens.test.tsx`.
- [x] 3.2 Add `All`, `Appliances`, `Vehicles`, and `Warranty Expiring` filter chips to `src/app/(tabs)/assets.tsx` and update `KB.md` with the new warranty schedule, `markScheduleServiced`, and filter behaviors; verify via `src/__tests__/screens.test.tsx`.

## 4. End-to-End Verification

- [x] 4.1 Run `npx tsc --noEmit && npx expo lint && npm test` and verify zero TypeScript, ESLint, or Jest failures across the full suite.
