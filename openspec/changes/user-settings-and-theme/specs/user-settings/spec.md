# Spec Delta

## Purpose

Provide a dedicated Settings experience where users can configure the app's visual theme (`System`, `Light`, `Dark`), manage a local profile photo, and update personal information (`name`, `mobile`, `city`, `currency`).

## ADDED Requirements

### Requirement: Dedicated Settings route and header entry point
The system SHALL expose a `/settings` modal route in the root Expo Router Stack and provide a Settings button in the tab header so users can access Settings from anywhere in the main tabs.

#### Scenario: Opening Settings from the tab header
- **WHEN** the user taps the Settings icon button in the tab header
- **THEN** Expo Router navigates to `/settings`

### Requirement: App theme preference with live light and dark palettes
The system SHALL support `system`, `light`, and `dark` theme modes, persist `preferred_theme` locally in SQLite `sync_meta`, restore it at boot before rendering screens, and reactively update UI surfaces, text, borders, headers, and tab bars.

#### Scenario: Switching app theme to Dark and persisting across restart
- **WHEN** the user selects `Dark` on the Settings screen
- **THEN** all visible surfaces and navigation bars switch immediately to the dark palette
- **AND** `preferred_theme = 'dark'` persists in SQLite `sync_meta` so restarting the app offline restores Dark mode

### Requirement: Local profile photo management
The system SHALL allow users to pick a profile photo from the photo library or camera, compress and save it locally under `Paths.document/avatars/`, display it on Settings and Insights, or remove it to fall back to user initials.

#### Scenario: Uploading and removing a profile photo
- **WHEN** the user picks a photo on the Settings screen
- **THEN** the image is resized and compressed to JPEG under `Paths.document/avatars/` and displayed as the user's avatar
- **AND** tapping `Remove Photo` deletes the local file and restores the initials fallback

### Requirement: Personal information editor
The system SHALL allow users to view and edit `name`, `mobile`, `city`, and `currency` on `/settings`, persist them in SQLite `sync_meta`, and sync them to Firestore when signed in and online.

#### Scenario: Saving personal information in Settings
- **WHEN** the user updates their Name, Mobile, City, and Currency and taps `Save Settings`
- **THEN** the profile updates in SQLite `sync_meta`, active currency formatting updates immediately, and `/users/{uid}` is merged in Firestore if signed in and online
