# Design

## Context

See `proposal.md` for motivation. Currently `src/theme/tokens.ts` exports a static light `colors` object, `src/hooks/useCurrency.ts` provides a reactive store for `preferred_currency` backed by SQLite `sync_meta`, and `src/services/syncService.ts` manages `profile_name`, `profile_mobile`, `profile_email`, `profile_photo_url`, and `preferred_currency`.

## Goals / Non-Goals

**Goals:**
- Provide a reactive `useAppTheme()` hook and `lightColors` / `darkColors` palettes mirroring the existing `useCurrency()` pattern with zero new third-party dependencies.
- Keep profile photos compressed and local (`Paths.document/avatars/`) on Spark plan without requiring Firebase Storage.
- Preserve backwards compatibility with existing `colors` imports while enabling theme-aware styling on screens, headers, and tabs.

**Non-Goals:**
- Custom user-picked accent hex colors or Firebase Storage binary avatar uploads.

## Decisions

- **Reactive theme store (`src/theme/tokens.ts` + `src/hooks/useAppTheme.ts`)**:
  - *Rationale:* Mirrors `money.ts` + `useCurrency.ts`. Stores `ThemeMode = 'system' | 'light' | 'dark'` in module state synced with `sync_meta` (`preferred_theme`), resolves `'system'` via `Appearance.getColorScheme()` / `useColorScheme()`, and notifies subscribed components on change.
  - *Alternative considered:* Wrapping the entire tree in React Context only. Rejected because module-level theme state lets non-component helpers and navigation options read the active theme cleanly.

- **Local avatar storage (`Paths.document/avatars/`) + Firestore `photoUrl` guard**:
  - *Rationale:* Resizes avatars to `400px` width at `0.7` JPEG quality using `expo-image-manipulator` + `expo-file-system`. When syncing `/users/{uid}` to Firestore, only `http(s)://` URLs (such as Google profile photos) are sent remotely; `file://` URIs stay local in `sync_meta` (`profile_local_avatar_uri`) so a second device does not receive a broken local file path.

- **Firestore Security Rules extension (`firestore.rules`)**:
  - *Rationale:* Add optional/nullable `city` (0–100 chars) and `theme` (`'system' | 'light' | 'dark'`) to `isValidUserProfile(data)` via the `firestore-rules-author` subagent and deploy rules.

## Risks / Trade-offs

- **Not every screen stylesheet updates dynamically if static `StyleSheet.create` captures light `colors` at module load** → Mitigation: Move dynamic `backgroundColor` / `color` / `borderColor` overrides into `useMemo(() => createStyles(theme.colors), [theme.colors])` on themed screens (`_layout.tsx`, `(tabs)/*`, `settings.tsx`, `auth/*`, `asset/*`, `expense/add.tsx`).
