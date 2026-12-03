# Friendly Clash mobile

Android-first Expo + React Native application. Uses Expo SDK 56, Expo Router, TypeScript, Manrope and the Midnight & Gold visual system.

## Local development

Requirements: Node.js 20.19+ and npm.

```bash
npm ci
npm run start --workspace @friendly-clash/mobile
```

Google Sign-In and SecureStore require a native development/preview build; they are not available in Expo Go. Use an Android device or emulator with a freshly built APK:

```bash
cd apps/mobile
npx eas-cli@latest build --platform android --profile preview
```

The `preview` profile creates an installable APK. Open the EAS artifact URL on Android, download the APK, and approve installation from the browser when prompted.

## Authentication and profiles

- Sign-in uses the Android Google Sign-In SDK to obtain an ID token, then calls Supabase Auth `signInWithIdToken`. The app config uses the Google **Web Client ID** as the SDK server client ID; the Android OAuth client is registered in Google Cloud using package `com.umang.friendlyclash` and the EAS preview signing SHA-1.
- Supabase URL, publishable key and Google Web Client ID are public mobile configuration. Never put the Google Web Client Secret or Supabase service-role key in the app.
- Supabase sessions are persisted through Expo SecureStore. The adapter splits larger session values into smaller encrypted key/value records.
- First sign-in routes to player-card onboarding. Usernames are globally unique, lowercase, 3–20 characters and limited to letters, numbers and underscores. Display names are 2–40 characters.
- Avatar files are stored in the public `avatars` bucket under the user's UUID folder. Storage policies restrict writes/deletes to that user folder. Uploads are limited to JPEG, PNG or WebP and 5 MB.
- Account deletion calls the authenticated `delete-account` Edge Function. It removes the user's avatar files, then permanently deletes the Supabase Auth user and cascades the profile row.

## Supabase setup

The migration in `supabase/migrations` creates the profile table, row-level security, avatar bucket and owner-only storage policies. Apply the migration before running the app. The `delete-account` Edge Function is deployed to the Friendly Clash Supabase project with JWT verification enabled and uses the server-only Supabase service-role key from the Edge Function environment.

Configure Google in Supabase Dashboard > Authentication > Providers > Google. Keep the Web Client Secret only in that dashboard; the Web and Android Client IDs belong in the provider's Client IDs field.

## Tests and checks

From the repository root:

```bash
npm ci
npm run check
```

This includes mobile unit tests, strict TypeScript checks and Android Metro export. The RLS integration test is in `supabase/tests/profiles_rls.test.sql`; it can be run with the Supabase CLI test database. The two-user RLS assertions were also executed against the connected Friendly Clash project in a rollback-only transaction.

Physical-device Google sign-in, avatar picker and account-deletion verification are separate from CI and must be recorded after testing on Android.

## Scope boundary

Home, Games and Friends remain shell-level screens. Phase 4 adds Google sign-in, persistent sessions, onboarding, player-card editing, avatar upload, sign-out and account deletion. Friend management, multiplayer rooms and match history remain later phases.
