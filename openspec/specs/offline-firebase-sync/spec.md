# Offline-First Firebase Sync

## Purpose
Keep all reads and writes fast and fully functional offline in local SQLite while queuing mutations in `sync_outbox` for automatic bidirectional Cloud Firestore synchronization when authenticated and online.

## Requirements

### Requirement: Transactional outbox enqueueing
The system SHALL record every local create, update, and delete mutation on `categories`, `assets`, `maintenance_schedules`, and `expenses` into `sync_outbox` (`id = "${entity_type}:${entity_id}"`) inside the same SQLite `withTransactionAsync` block as the primary write.

#### Scenario: Creating an expense offline queues a pending sync item
- **WHEN** an expense is created while the device is offline
- **THEN** the `expenses` row and a `sync_outbox` upsert entry are committed atomically
- **AND** `getSyncStatus()` reports the incremented `pendingCount` and `isOnline: false`

### Requirement: Bidirectional Firestore sync with delete tombstones
The system SHALL push queued upserts and soft-delete tombstones (`{ id, updatedAt, deletedAt }`) to `/users/{uid}/{entityType}/{entityId}` in FK order (`categories`, `assets`, `schedules`, `expenses`), pull remote documents with `updatedAt > last_pulled_at` without re-queuing them into `sync_outbox`, and reconcile maintenance notifications if schedules changed.

#### Scenario: Pulling remote expense without re-enqueueing
- **WHEN** `syncNow` pulls a newer remote expense from `/users/{uid}/expenses`
- **THEN** the local `expenses` table is updated with the remote record
- **AND** `sync_outbox` remains empty (`count = 0`)

#### Scenario: Remote delete tombstone removes local record
- **WHEN** `syncNow` pulls a remote document containing `deletedAt >= local.updated_at`
- **THEN** the corresponding local row and any pending outbox entry for that entity are deleted

### Requirement: Automatic background and connectivity-triggered sync
The system SHALL monitor network connectivity via NetInfo, Firebase Auth state via `onAuthStateChanged`, and foreground `AppState` transitions to trigger `syncNow` automatically when online and signed in.

#### Scenario: Device transitions from offline to online
- **WHEN** NetInfo reports a transition from offline to online for a signed-in user
- **THEN** `syncNow('network_online')` runs automatically and clears pushed `sync_outbox` rows

### Requirement: Owner-scoped Firestore security rules
The system SHALL enforce `request.auth != null && request.auth.uid == userId` and strict field/type/length/immutability validation in `firestore.rules` for `/users/{userId}` and its `categories`, `assets`, `schedules`, and `expenses` subcollections.

#### Scenario: Rejecting cross-user or malformed Firestore writes
- **WHEN** an unauthenticated request or a user with `uid != userId` attempts to read or write `/users/{userId}/**`
- **THEN** Firestore Security Rules deny the operation
