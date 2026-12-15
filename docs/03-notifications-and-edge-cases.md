# 03 — Notification Scheduling & Edge Cases

## Notification Reconciliation Rules
- Treat scheduled OS notifications as derived state from `maintenance_schedules` and `assets`.
- Always cancel previously scheduled notification IDs for a `schedule_id` before scheduling new ones.
- Schedule date-based alerts at `09:00` local time on `next_due_date - lead_days`, honoring `snoozed_until` when later than the default trigger date.
- Trigger vehicle odometer proximity alerts when `current_odometer_km < next_due_km` and `next_due_km - current_odometer_km <= 500`.

## Key Edge Cases
- **Backdated Service Logs:** Use `expense.expense_date` (not `created_at`) to compute `next_due_date`; avoid overwriting a newer `last_completed_on` with an older historical record.
- **Multiple Schedules per Asset:** Link service/renewal expenses to a specific `schedule_id` rather than resetting every schedule on the asset.
- **Odometer Rollbacks:** Prompt with a confirmation warning if a new reading is lower than `current_odometer_km`.
- **Month-End Clamping:** Clamp target day-of-month to the last day of the target month when adding months.
- **Storage Bloat:** Compress receipt photos on capture (`1200px` width, JPEG) and store inside `FileSystem.documentDirectory/receipts/`.
