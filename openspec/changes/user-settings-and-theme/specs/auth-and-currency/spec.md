# Spec Delta

## ADDED Requirements

### Requirement: Extended user profile metadata and theme sync
The system SHALL allow optional `city` and `theme` (`system` | `light` | `dark`) fields in local `sync_meta` profile storage and in Cloud Firestore `/users/{userId}` security rules, while preserving local-only avatar URIs when a device-local photo is selected.

#### Scenario: Syncing extended profile fields to Firestore
- **WHEN** a signed-in user saves `name`, `mobile`, `city`, `currency`, and `theme`
- **THEN** Firestore Security Rules validate and accept the `/users/{uid}` merge write
- **AND** only `https://` photo URLs or `null` are synced remotely while local `file://` avatar URIs remain stored locally in `sync_meta`
