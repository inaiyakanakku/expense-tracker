# 02 — Relational Schema & Screen-by-Screen User Flows

## Core Entities
- `users`: Account details, default currency (`INR`), monthly budget, household membership.
- `categories`: Standard and user-created expense categories.
- `assets`: Vehicles, appliances, and gadgets (`purchase_date`, `purchase_price_minor`, `warranty_expires_on`, `current_odometer_km`, service vendor contact).
- `maintenance_schedules`: Time-based, odometer-based, or fixed-date intervals (`interval_months`, `interval_km`, `lead_days`, `next_due_date`, `next_due_km`, `snoozed_until`, `notification_ids_json`).
- `expenses`: Unified transaction ledger (`amount_minor`, `expense_date`, `expense_type`, optional `asset_id`, optional `schedule_id`, `odometer_km`, `notes`).
- `expense_attachments`: Receipt/bill files linked to expenses and assets.

## Screen Flows
1. **Home / Ledger (`/(tabs)/index.tsx`):** Monthly spend summary with `All Spend` / `Assets Only` toggle, `Due Soon` strip, recent transactions feed, and `+ Add Expense` button.
2. **Add Expense (`/expense/add.tsx`):** Amount, date, payment mode, category, optional asset link, asset expense type (`Routine Service`, `Fuel`, `Repair / Part`, `Insurance / AMC`), schedule reset selector, vehicle odometer, and bill photo capture.
3. **Assets Hub (`/(tabs)/assets.tsx`):** Asset cards showing warranty status, running spend, total cost, and next due date.
4. **Add Asset (`/asset/new.tsx`):** Preset-driven creation with auto-generated maintenance schedules.
5. **Asset Detail (`/asset/[id].tsx`):** Ownership metrics, active schedules (Log Expense & Reset / Snooze 7d), service vendor call action, and chronological timeline with receipt thumbnails.
6. **Insights (`/(tabs)/insights.tsx`):** Repair-vs-replace watch (>= 40% repair-to-purchase ratio), monthly category breakdown bars, and upcoming reminders queue.
