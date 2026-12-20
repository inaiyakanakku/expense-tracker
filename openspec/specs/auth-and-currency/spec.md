# Authentication & Display Currency

## Purpose
Provide dedicated Sign In and Sign Up flows supporting Email/Password registration with user profile fields (`name`, `mobile`, `email`, `currency`) and Google Sign-In across native and web, with local persistence and Firestore `/users/{uid}` synchronization.

## Requirements

### Requirement: Dedicated Sign In and Sign Up routes
The system SHALL expose `/auth/sign-in` and `/auth/sign-up` modal routes in the root Expo Router Stack and link to them from the Cloud Sync card in Insights.

#### Scenario: Navigating between Sign In and Sign Up
- **WHEN** the user taps `Sign In` or `Sign Up` in Insights, or toggles between `Create Account` and `Sign In` on the auth screens
- **THEN** Expo Router navigates cleanly between `/auth/sign-in` and `/auth/sign-up`

### Requirement: Email/Password registration with profile and currency
The system SHALL collect `name`, `mobile`, `email`, `password` (minimum 6 characters), and preferred `currency` on `/auth/sign-up`, validate them before submission, persist the profile locally in `sync_meta`, and sync `/users/{uid}` to Firestore.

#### Scenario: Creating a new account with profile details and currency
- **WHEN** the user submits valid Name, Mobile, Email, Password, and selects `USD ($)` on `/auth/sign-up`
- **THEN** `signUpWithProfile` creates the Firebase Auth user, sets `displayName`, stores profile and `preferred_currency = 'USD'` in SQLite `sync_meta`, updates active currency formatting, and triggers `syncNow('sign_up')`

### Requirement: Cross-platform Google Sign-In and Sign-Up
The system SHALL support `Continue with Google` / `Sign Up with Google` using native `@react-native-google-signin/google-signin` (`GoogleAuthProvider.credential(idToken)` + `signInWithCredential`) on Android/iOS and `signInWithPopup` on Web, while respecting any currency or mobile value entered during sign-up.

#### Scenario: Signing in with Google on native mobile
- **WHEN** the user taps `Continue with Google` on Android or iOS
- **THEN** `signInWithGoogle` configures `GoogleSignin` with `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, exchanges the returned `idToken` with Firebase Auth, stores the user's Google profile locally, and runs `syncNow('google_sign_in')`

### Requirement: Supported display currencies and offline restoration
The system SHALL support `INR`, `USD`, `EUR`, `GBP`, `AED`, and `SGD` via `formatMoney`/`formatInr` and `useCurrency()`, restore `preferred_currency` from SQLite `sync_meta` at app boot, and allow editing profile and currency from Insights.

#### Scenario: Currency preference persists offline across restarts
- **WHEN** the user selects `GBP` and restarts the app offline
- **THEN** `loadSavedCurrencyPreference()` restores `GBP` during boot so all Ledger, Assets, Insights, and form currency labels render in `£`
