# Expense Ledger

## Purpose
Provide an offline-first, fast-entry personal expense ledger backed by local SQLite, using integer minor-unit currency amounts, local calendar dates, compressed local receipt attachments, and portable JSON/CSV backup and restore.

## Requirements

### Requirement: Local SQLite ledger initialization and integrity
The system SHALL store all categories, expenses, and attachment metadata in a local SQLite database (`asset_expense_ledger.db`) with `PRAGMA foreign_keys = ON;` enabled (and `PRAGMA journal_mode = WAL;` on native platforms) and idempotent default system categories seeded at startup.

#### Scenario: Application boot initializes schema and default categories
- **WHEN** the application starts on native or web
- **THEN** schema migrations through the latest `user_version` run before screens render
- **AND** default system categories are inserted using `INSERT OR IGNORE` without duplicating existing categories

### Requirement: Integer minor-unit amount and local calendar date validation
The system SHALL store all monetary amounts as integer minor units (`amount_minor > 0`) and all expense dates as strict local `YYYY-MM-DD` calendar strings, rejecting zero/negative/non-integer amounts and invalid calendar dates (such as `2026-02-30` or `2026-04-31`).

#### Scenario: Saving a general expense in minor units
- **WHEN** a user enters `120.50` in the Add Expense screen, selects a category, and taps Save
- **THEN** `createExpenseWithAssetSync` persists `amount_minor = 12050` inside a single SQLite transaction
- **AND** the dashboard displays the formatted amount and updates the current month's spend summary

#### Scenario: Rejecting invalid amount or calendar date
- **WHEN** a caller passes `amountMinor <= 0` or an invalid calendar date such as `2026-02-30`
- **THEN** the expense repository throws a validation error and writes no rows to SQLite

### Requirement: Search, filter, edit, and transactional delete
The system SHALL support paginated expense listing (`limit`/`offset`), search across notes/categories/assets, `All Spend` vs. `Assets Only` filtering, inline custom category creation, and transactional editing or deletion of expenses.

#### Scenario: Filtering ledger by asset spend and search query
- **WHEN** the user toggles `Assets Only` or enters a search term on the Ledger screen
- **THEN** the transaction list updates to show only matching expenses

#### Scenario: Deleting an expense removes its local receipt file
- **WHEN** an expense with an attached receipt photo is deleted
- **THEN** the `expenses` row and `expense_attachments` row are removed from SQLite
- **AND** the corresponding compressed JPEG file under `Paths.document/receipts/` is deleted

### Requirement: Compressed local receipt storage
The system SHALL resize attached receipt images to a maximum width of `1200px` at `0.65` JPEG quality and store them locally under `Paths.document/receipts/` without uploading receipt binaries to Firestore.

#### Scenario: Attaching a receipt photo to an expense
- **WHEN** the user captures or picks a receipt photo and saves an expense
- **THEN** the image is compressed to JPEG and moved into `Paths.document/receipts/`
- **AND** `expense_attachments` records the local URI linked to the `expense_id`

### Requirement: JSON backup, CSV export, and transactional restore
The system SHALL export full JSON backups (`schemaVersion: 1`) and RFC-4180 escaped CSV ledgers, and SHALL validate and restore JSON backups inside a single SQLite transaction.

#### Scenario: Restoring a valid JSON backup
- **WHEN** the user imports a JSON backup with `schemaVersion === 1`
- **THEN** `restoreBackupFromJsonString` validates the payload structure, restores categories, assets, schedules, expenses, and attachments inside `withTransactionAsync` with `notification_ids_json` reset to `'[]'`
- **AND** all active maintenance schedules are reconciled after the restore completes
