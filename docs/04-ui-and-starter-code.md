# 04 — Starter Code Map

- `src/constants/assetTemplates.ts`: Pre-configured templates for 2-Wheeler, Car, Air Conditioner, RO Water Purifier, Washing Machine, Home Inverter & Battery, Refrigerator, and Custom Asset.
- `src/db/client.ts`: SQLite connection, WAL mode, foreign keys, and schema migrations.
- `src/db/seed.ts`: Default category seeding and `createAssetFromTemplate`.
- `src/db/repositories/expenseRepo.ts`: Transactional expense creation with odometer and maintenance schedule recalculation.
- `src/db/repositories/assetRepo.ts`: Monthly spend summary, asset ownership stats, and due-soon schedule queries.
- `src/db/repositories/scheduleRepo.ts`: SQLite notification ID store and `syncScheduleNotificationsById`.
- `src/services/notifications.ts`: `computeNextDueDate` and `reconcileNotificationsForSchedule`.
- `src/services/attachments.ts`: Compressed receipt storage and deletion helper.
- `src/services/exportService.ts`: Full JSON backup and CSV expense ledger export.
- `src/app/_layout.tsx` & `src/app/(tabs)/_layout.tsx`: Startup initialization, notification routing, and tab navigation.
- `src/app/(tabs)/index.tsx`, `src/app/expense/add.tsx`, `src/app/(tabs)/assets.tsx`, `src/app/asset/new.tsx`, `src/app/asset/[id].tsx`, `src/app/(tabs)/insights.tsx`: MVP screens.
