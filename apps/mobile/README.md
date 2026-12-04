# Friendly Clash mobile

Android-first Expo + React Native application. Uses Expo SDK 56, Expo Router, TypeScript, Manrope and the Midnight & Gold visual system.

## Local development

Requirements: Node.js 22+ and npm.

```bash
npm ci
npm run start --workspace @friendly-clash/mobile
```

Google Sign-In and SecureStore require a native development/preview build; they are not available in Expo Go. To avoid repeated EAS build waits, keep using the currently installed preview build during feature implementation and rely on unit/CI checks for code changes. Generate another APK only when a native configuration change requires it or for the final integrated release.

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

## Friends and presence (Phase 5)

The Friends tab loads the current share code, searches exact usernames (optionally prefixed by `@`) or 16-character share codes, sends requests, and displays incoming/outgoing requests, accepted friends and players you blocked. Requests can be accepted, declined or cancelled; accepted friends can be removed or blocked; blocked players can be unblocked. The native share sheet sends the username and share code to other apps.

Presence is scoped to private topics named `fc-presence:<user UUID>`. The app publishes only the signed-in user's own foreground presence and reads presence for accepted friends. The database enforces these boundaries with RLS policies on `realtime.messages`.

**Required Dashboard setting:** open Supabase Dashboard → Realtime → Settings and turn **Allow public access** off. Private-channel RLS will not be enforced while public access is allowed. This is a project-level setting, not a database migration.

## Local room-server connection

Set `EXPO_PUBLIC_GAME_SERVER_URL` in the repository-root `.env` before starting Expo. For the Android emulator use `http://10.0.2.2:2567`; for a physical phone use the development computer's LAN IP on the same Wi-Fi network.

Start the server in another terminal after setting `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`:

```bash
npm run dev --workspace @friendly-clash/server
```

The Games tab supports room creation, room-code joining, host lobby options, ready state, turn intents and a reconnect token stored in SecureStore. The interactive Ludo board arrives in Phase 7.

## Tests and checks

From the repository root:

```bash
npm ci
npm run check
```

This includes mobile unit tests, strict TypeScript checks and Android Metro export. The RLS integration tests are in `supabase/tests/profiles_rls.test.sql` and `supabase/tests/friends_rls.test.sql`; they can be run with the Supabase CLI test database. The two-user profile checks and three-user friendship authorization assertions were also executed against the connected Friendly Clash project in rollback-only transactions.

Physical-device Google sign-in, avatar picker and account-deletion verification are separate from CI and must be recorded after testing on Android.

## Scope boundary

Home links into the Games tab. The Games tab connects to the Phase 6 Colyseus server to create a private Ludo room, join by room code, change host options, mark ready, start and send test roll/token actions. The interactive Ludo board arrives in Phase 7. Phase 4 adds Google sign-in, persistent sessions, onboarding, player-card editing, avatar upload, sign-out and account deletion. Phase 5 adds friend discovery and requests, blocks and online presence.
