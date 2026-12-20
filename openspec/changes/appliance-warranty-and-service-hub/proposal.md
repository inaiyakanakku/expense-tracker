# Proposal

## Why

The app already tracks general expenses, asset presets, warranty end dates, and recurring maintenance schedules, but appliance owners still miss expiring warranties, cannot tell overdue services apart from upcoming ones at a glance, and have no fast way to record a free warranty/AMC service visit to advance their next service schedule. Closing these gaps turns the existing asset ledger into a complete appliance warranty and maintenance hub.

## What Changes

- Automatically create, update, or deactivate a `fixed_date` **Warranty Expiry** reminder schedule (default 30-day lead time) whenever an asset has `warranty_expires_on` set during creation or editing.
- Surface explicit **Overdue** vs. **Due Soon** vs. **Warranty Expiring** status badges (e.g., `Overdue by Xd`, `Due today`, `Due in Xd`) on the Ledger `Due Soon` strip, Assets Hub, Asset Detail schedules, and Insights reminders queue.
- Add a **Mark Serviced (Covered / Free)** quick action on Asset Detail schedules that updates `last_completed_on`, `next_due_date`, `next_due_km`, and clears `snoozed_until` atomically (with optional service note) without requiring a non-zero expense amount.
- Add filter chips (`All`, `Appliances`, `Vehicles`, `Warranty Expiring`) on the Assets Hub screen so users can focus on household appliances or expiring warranties quickly.

## Capabilities

### New Capabilities
<!-- No net-new capability path needed; all changes extend the existing asset-maintenance domain. -->

### Modified Capabilities
- `asset-maintenance`: Add automatic warranty-expiry reminder scheduling (`warranty_expires_on`), overdue vs. due-soon status classification, zero-cost/covered schedule completion (`Mark Serviced`), and Assets Hub appliance/warranty filtering.

## Impact

- **Database & Repositories:** `src/db/seed.ts`, `src/db/repositories/assetRepo.ts`, `src/db/repositories/scheduleRepo.ts` (and `sync_outbox` / Firestore sync compatibility with existing `maintenance_schedules` schema).
- **UI Screens:** `src/app/(tabs)/assets.tsx`, `src/app/(tabs)/index.tsx`, `src/app/(tabs)/insights.tsx`, `src/app/asset/[id].tsx`, `src/app/asset/edit.tsx`.
- **Tests & Docs:** `src/__tests__/expenseRepo.test.ts`, `src/__tests__/screens.test.tsx`, `KB.md`.
