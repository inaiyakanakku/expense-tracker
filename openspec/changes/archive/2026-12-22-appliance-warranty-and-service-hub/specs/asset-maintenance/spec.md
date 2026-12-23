# Spec Delta

## ADDED Requirements

### Requirement: Automatic warranty expiry reminder schedule
The system SHALL automatically create, update, or deactivate a `fixed_date` warranty expiry reminder schedule (with a 30-day lead time) whenever an asset is created or edited with a `warranty_expires_on` date.

#### Scenario: Creating an appliance with a warranty date schedules a warranty reminder
- **WHEN** a user creates a Split AC with `warranty_expires_on = '2028-06-15'`
- **THEN** a `fixed_date` schedule titled `Warranty Expiry` with `next_due_date = '2028-06-15'` and `lead_days = 30` is created in the same transaction
- **AND** local notifications are reconciled for that warranty schedule

#### Scenario: Updating or clearing warranty date updates the warranty reminder
- **WHEN** the user edits the asset to extend `warranty_expires_on` to `'2029-06-15'` or clears it
- **THEN** the existing `Warranty Expiry` schedule updates its `fixed_due_date`/`next_due_date` (or deactivates when cleared) and re-syncs local notifications

### Requirement: Overdue and due-soon status classification
The system SHALL classify active maintenance and warranty schedules by comparing `next_due_date` against the local device calendar date (`YYYY-MM-DD`): `Overdue` when `next_due_date < today`, `Due today` when `next_due_date == today`, and `Due in Xd` when within the upcoming horizon.

#### Scenario: Overdue service is highlighted distinctly from upcoming services
- **WHEN** a schedule has `next_due_date = '2026-12-10'` and today is `'2026-12-20'`
- **THEN** the Ledger Due Soon strip, Asset Detail schedule card, and Insights Reminders queue display an `Overdue by 10d` status indicator

### Requirement: Zero-cost warranty or covered service completion
The system SHALL provide a `Mark Serviced` action on active schedules that records service completion without requiring a paid expense entry, advancing `last_completed_on`, `next_due_date`, and `next_due_km` and clearing `snoozed_until` atomically inside a SQLite transaction.

#### Scenario: Marking a covered warranty service completed
- **WHEN** the user taps `Mark Serviced` on an active recurring schedule and confirms today's date (and optional odometer reading / note)
- **THEN** `last_completed_on` advances to the completion date, `next_due_date` and `next_due_km` advance by the schedule's intervals, `snoozed_until` resets to `null`, `sync_outbox` enqueues the update, and local notifications are reconciled

### Requirement: Assets Hub filtering by category and warranty status
The system SHALL provide filter chips (`All`, `Appliances`, `Vehicles`, `Warranty Expiring`) on the Assets Hub screen so users can isolate household appliances, vehicles, or assets whose warranty expires within 60 days.

#### Scenario: Filtering Assets Hub to Appliances
- **WHEN** the user selects the `Appliances` filter chip on the Assets Hub
- **THEN** only non-vehicle assets (`split_ac`, `ro_purifier`, `washing_machine`, `inverter_battery`, `refrigerator`, `custom_asset`) are displayed
