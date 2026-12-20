# Asset Maintenance & Total Cost of Ownership

## Purpose
Track vehicles and household appliances from preset templates or custom configurations, compute Total Cost of Ownership (TCO) and repair-vs-replace alerts, maintain recurring service/odometer schedules with backdate and rollback safety, and schedule local maintenance reminders.

## Requirements

### Requirement: Preset asset templates and warranty calculation
The system SHALL provide typed asset templates (`vehicle_2w`, `vehicle_4w`, `split_ac`, `ro_purifier`, `washing_machine`, `inverter_battery`, `refrigerator`, `custom_asset`) and create the asset plus its initial maintenance schedules atomically inside `withTransactionAsync`.

#### Scenario: Creating a 2-Wheeler asset from preset template
- **WHEN** the user selects `vehicle_2w`, enters purchase date, purchase price, and odometer reading, and saves
- **THEN** the `assets` row and default schedules (`Engine Oil & General Service`, `Motor Insurance Renewal`, `PUC (Emission) Certificate`) are inserted in one transaction
- **AND** `warranty_expires_on` defaults to `purchase_date` plus the template's `defaultWarrantyMonths` using month-end clamping

### Requirement: Month-end clamped schedule date math
The system SHALL calculate `next_due_date` using local calendar math (`addMonthsClamped`) that clamps day-of-month to the last valid day of the target month.

#### Scenario: Advancing a month-end service date
- **WHEN** a monthly schedule is completed on `2026-01-31`
- **THEN** `next_due_date` resolves to `2026-02-28` (or `2024-02-29` in a leap year)

### Requirement: Backdated service log protection and schedule rollback
The system SHALL compute schedule resets from `expense.expense_date`, only advance `last_completed_on`, `next_due_date`, and `next_due_km` when `!last_completed_on || expenseDate >= last_completed_on`, and recalculate schedules from remaining linked expenses (or `assets.purchase_date`) when a linked expense is edited or deleted.

#### Scenario: Logging a backdated service expense does not overwrite newer completion
- **WHEN** a schedule has `last_completed_on = '2026-08-01'` and the user logs a backdated expense for `'2026-03-01'`
- **THEN** the expense is recorded in history and running spend
- **AND** `last_completed_on` and `next_due_date` remain anchored to `'2026-08-01'`

#### Scenario: Deleting the latest linked service expense rolls back schedule due date
- **WHEN** the latest expense linked to a schedule is deleted
- **THEN** `deleteExpenseWithScheduleRecalc` recalculates `last_completed_on` and `next_due_date` from the most recent remaining linked expense, or falls back to `assets.purchase_date`

### Requirement: Vehicle odometer monotonic guard with explicit override
The system SHALL preserve the highest recorded odometer reading using `MAX(COALESCE(current_odometer_km, 0), newOdometer)` unless the user confirms a lower reading (`allowLowerOdometer: true`) after receiving a confirmation prompt.

#### Scenario: Prompting on lower odometer entry
- **WHEN** an asset has `current_odometer_km = 14500` and the user attempts to save `13500`
- **THEN** the UI presents a `Lower odometer reading` confirmation alert with `Edit` and `Save Anyway` options

### Requirement: Local maintenance notifications and snooze suppression
The system SHALL reconcile local notifications idempotently per schedule by canceling stale IDs stored in `notification_ids_json`, scheduling due alerts at `09:00` local time (`next_due_date - lead_days` or `snoozed_until`), triggering odometer proximity alerts when `0 < next_due_km - current_odometer_km <= 500`, and hiding snoozed schedules from `Due Soon` until `snoozed_until` passes.

#### Scenario: Snoozing a schedule suppresses Due Soon and reschedules reminder
- **WHEN** the user taps `Snooze 7d` on a schedule
- **THEN** `snoozed_until` is set to today + 7 days, the schedule is excluded from `getDueSoonSchedules`, and its local notification is rescheduled for the snooze date at `09:00`

### Requirement: Total Cost of Ownership, Repair-vs-Replace Watch, and PDF report
The system SHALL aggregate per-asset `routine_service_minor`, `repair_minor`, `fuel_minor`, `total_running_minor`, and `purchase_price_minor + total_running_minor`, flag assets where `repair_minor / purchase_price_minor >= 0.40` on Insights, and generate an HTML-to-PDF asset service report.

#### Scenario: Flagging an asset at 40% repair-to-purchase threshold
- **WHEN** an asset has `purchase_price_minor = 1000000` and cumulative `repair_minor = 450000`
- **THEN** the Insights Repair-vs-Replace Watch section displays the asset at `45%` of purchase price
