# Tasks

## 1. Theme System & Boot Restoration

- [x] 1.1 Define `ThemeMode` (`system` | `light` | `dark`), `lightColors`, `darkColors`, and reactive theme store helpers (`getAppThemeMode`, `setAppThemeMode`, `subscribeAppTheme`) in `src/theme/tokens.ts` and `src/hooks/useAppTheme.ts`; verify with unit tests in `src/__tests__/datesAndMoney.test.ts` or `src/__tests__/theme.test.ts` (`npm test`).
- [x] 1.2 Restore saved `preferred_theme` from SQLite `sync_meta` at startup in `src/app/_layout.tsx` (`loadSavedThemePreference`) and wire live dark/light colors into `src/app/_layout.tsx` and `src/app/(tabs)/_layout.tsx`; verify via `npx tsc --noEmit`.

## 2. Profile Photo, Extended Personal Info & Firestore Rules

- [x] 2.1 Add local avatar compression/storage (`saveCompressedAvatar`, `deleteLocalAvatarFile`) under `Paths.document/avatars/` in `src/services/attachments.ts`; verify with unit tests mocking `expo-file-system` / `expo-image-manipulator`.
- [x] 2.2 Extend `UserProfile`, `SyncStatus`, `updateUserProfile`, and `syncNow` in `src/services/syncService.ts` to persist `city`, `theme`, and local `avatarUri` in `sync_meta` while syncing `city` and `theme` (and only `https://` `photoUrl`) to Firestore `/users/{uid}`; verify in `src/__tests__/syncService.test.ts` (`npm test -- syncService`).
- [x] 2.3 Update `firestore.rules` via `firestore-rules-author` to allow optional `city` and `theme` fields on `/users/{userId}` and validate with `firebase deploy --only firestore:rules --dry-run`.

## 3. Settings Screen & Dynamic Screen Theming

- [x] 3.1 Create `src/app/settings.tsx` (modal route registered in `src/app/_layout.tsx`) with Appearance (`System` / `Light` / `Dark`), Avatar photo picker/removal, Personal Info (`name`, `mobile`, `email`, `city`, `currency`), and Cloud Sync summary; verify with `@testing-library/react-native` tests in `src/__tests__/settingsScreen.test.tsx`.
- [x] 3.2 Add Settings gear button in the tab header (`src/app/(tabs)/_layout.tsx`), apply `useAppTheme()` dynamic colors across `(tabs)/*`, `expense/add.tsx`, `asset/*`, and `auth/*`, and display the user's avatar photo in `src/app/(tabs)/insights.tsx` and `KB.md`; verify via `src/__tests__/screens.test.tsx`.

## 4. End-to-End Verification

- [x] 4.1 Run `npx tsc --noEmit && npx expo lint && npm test` and verify zero TypeScript, ESLint, or Jest failures across all suites.
