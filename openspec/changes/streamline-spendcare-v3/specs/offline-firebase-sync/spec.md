## ADDED Requirements

### Requirement: Automatic receipt metadata sync during `syncNow()`
The system SHALL invoke `syncPendingReceiptMetadata()` at the end of a successful authenticated online `syncNow()` cycle inside a fault-isolated `try/catch`, keeping `local_uri` images offline-first and Spark-plan compatible.

#### Scenario: Receipt metadata syncs automatically on online sync
- **WHEN** a signed-in user runs `syncNow()` while online with pending `expense_attachments`
- **THEN** attachment metadata is pushed to `/users/{uid}/attachments/{id}` without requiring manual Settings interaction

### Requirement: Household sharing invite codes and discoverability
The system SHALL let users create (`SC-XXXXXX`), join by exact invite code, and leave a household in Settings, backed by `/households/{inviteCode}` Firestore rules, and SHALL surface current household sharing status on the Insights Cloud Sync card.

#### Scenario: Viewing household status from Insights
- **WHEN** the user belongs to a household and opens the Insights tab
- **THEN** the Cloud Sync card displays the household name and invite code with a link to `/settings`
