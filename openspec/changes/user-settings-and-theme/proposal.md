# Proposal

## Why

Users currently have no dedicated Settings screen to customize the app's visual theme (`System`, `Light`, `Dark`), upload or change their profile photo, or manage personal details beyond basic name/mobile/currency inline in Insights. Adding a unified Settings experience personalizes the app and centralizes appearance, profile, and account preferences.

## What Changes

- Add a dedicated `/settings` modal/screen accessible from the app header (e.g. gear icon on `Insights` and `Ledger`).
- Add an **App Theme** selector (`System`, `Light`, `Dark`) backed by light and dark color palettes in `src/theme/tokens.ts`, persisted locally in SQLite `sync_meta` (`preferred_theme`), and applied across tabs, headers, and screens.
- Add **Profile Photo** management allowing users to pick or capture an avatar photo, compress and store it locally under `Paths.document/avatars/`, or remove it, with fallback to user initials.
- Expand **Personal Information** fields (`name`, `mobile`, `email`, `city`, `preferredCurrency`) with local SQLite persistence and Firestore `/users/{uid}` sync (updating `firestore.rules` allowlist for `theme` and `city`).

## Capabilities

### New Capabilities
- `user-settings`: Dedicated Settings screen, app theme preference (`System` / `Light` / `Dark`) with live light/dark palettes, local profile photo upload/removal, and personal information management.

### Modified Capabilities
- `auth-and-currency`: Extend `/users/{uid}` profile metadata and local `sync_meta` persistence to include `city` and `theme` alongside `name`, `mobile`, `email`, `photoUrl`, and `currency`.

## Impact

- **Theme & Hooks:** `src/theme/tokens.ts`, new `src/hooks/useAppTheme.ts`, `src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx`, and tab/modal screens consuming theme colors.
- **Profile, Avatars & Sync:** `src/services/attachments.ts` (or `src/services/avatarStorage.ts`), `src/services/syncService.ts`, `firestore.rules` (via `firestore-rules-author`).
- **UI & Tests:** New `src/app/settings.tsx`, header entry point in `src/app/(tabs)/_layout.tsx` / `insights.tsx`, `src/__tests__/screens.test.tsx`, `src/__tests__/syncService.test.ts`, and `KB.md`.
