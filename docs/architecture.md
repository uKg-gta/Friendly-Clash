# Friendly Clash architecture

## Repository workspaces

The repository uses npm workspaces (`apps/*` and `packages/*`):

- `apps/mobile` is the Android-first Expo/React Native client. It uses Expo SDK 56, React Native 0.85, Expo Router, TypeScript and the Midnight & Gold design system.
- `apps/web` is the existing browser PWA/Ludo prototype. It remains a reference and keeps its independent static deployment through GitHub Pages. Do not extend it.
- `packages/game-core` contains platform-independent TypeScript game contracts and rules.
- `apps/server` is deferred. The approved future multiplayer server is Node/TypeScript with Colyseus.

## Mobile shell and Phase 4 accounts

The Android application ID is `com.umang.friendlyclash`. The mobile shell uses Manrope, Midnight & Gold tokens, reusable controls and Home/Games/Friends/Profile tabs.

The Phase 4 auth provider uses native Google Sign-In to obtain a Google ID token and exchanges it with Supabase Auth. The Google Web Client ID is configured as the SDK server client ID. The Android OAuth client is registered in Google Cloud against the package and preview signing SHA-1. Google client secrets stay in Supabase Dashboard and are never bundled.

Supabase sessions persist through Expo SecureStore. The adapter chunks longer session values into 1,800-character items to stay below secure key/value storage limits; values remain encrypted by the platform keystore/keychain. Auto-refresh runs only while the app is active. Sign-out clears the current local device session.

First sign-in routes to onboarding for a player card. The profile stores a unique lowercase username, display name, avatar object path and timestamps. Editing and avatar upload are available from Profile. The user can sign out or permanently delete their account from the same screen.

## Supabase profiles, RLS and avatars

`public.profiles` uses the Auth user UUID as its primary key and cascades on Auth user deletion. Usernames are globally unique and lowercase (3–20 letters, numbers or underscores). Display names are constrained to 2–40 characters. The row stores the avatar storage path, not a user-supplied arbitrary URL.

RLS is enabled. Authenticated users can select, insert and update only the row whose `id` equals `auth.uid()`; users cannot delete profile rows directly. The database enforces username format, display-name length and avatar path ownership.

The `avatars` bucket is public for profile-image rendering, capped at 5 MB and limited to JPEG/PNG/WebP. Storage writes and deletes are limited to the current user's UUID folder. Public bucket access means anyone with the image URL can view an uploaded avatar; only the owner can mutate their files.

The authenticated `delete-account` Edge Function verifies the caller's JWT, removes avatar objects using the server-only service-role key, then permanently deletes the Auth user. The profile row cascades. The service-role key is available only in the Supabase Edge Function runtime, never in app configuration or Git.

Deleting the Auth user removes its refresh tokens, but a JWT that was already issued remains valid until its expiry. Future sensitive server actions must validate that the JWT's `session_id` is still present in `auth.sessions` where immediate revocation is required.

## Friends, blocks and online presence (Phase 5)

The Phase 5 migrations add a generated, immutable 16-character hexadecimal `profiles.friend_code`, `friendships` and `user_blocks`. Friendships use a canonical ordered UUID pair, remember who initiated the request and move through pending, accepted or declined. Blocks are directed: a block removes any existing friendship/request and prevents discovery or a new request in either direction until the blocker unblocks.

The relationship tables have RLS enabled. Clients cannot directly create or mutate friendship/block rows. Authenticated app actions use public SECURITY INVOKER RPC wrappers; those call narrowly scoped functions in the non-exposed `private` schema. Definer functions pin an empty search path and check `auth.uid()`. Search returns only the matched player's id, username, display name, avatar path and relationship status; general profile-table reads remain owner-only. Friend-code lookup and username lookup are exact-match only.

The Friends screen exposes the user's share code through the native Android share sheet, exact username/share-code search, incoming/outgoing requests, accept/decline/cancel, remove, block and unblock. It uses existing public avatar objects with an initials fallback.

Presence uses private Realtime topics named `fc-presence:<user UUID>`. A signed-in app session tracks the current user while the app is foregrounded; the Friends screen subscribes to accepted friends' topics. RLS on `realtime.messages` permits a user to publish only to their own presence topic and permits reads only on their own topic or an accepted friend's topic.

**Required project setting:** Supabase Dashboard → Realtime → Settings → disable **Allow public access** so public channels cannot bypass the private-channel authorization model. The app always creates channels with `config.private: true`. The dashboard setting is separate from the checked-in SQL policies.

## Shared game contract

`packages/game-core/src/types.ts` defines `GameModule` with player limits, initial state creation, legal-action lookup, injected randomness, player-scoped public views, terminal-state detection and results.

Rules consume intents and return state/events without side effects. The core does not establish network trust or persistence; the future authoritative server must own state and validate every intent.

## Classic Ludo core

`packages/game-core/src/ludo/board.ts` owns the logical loop, start offsets and safe squares. `ludo.ts` implements Classic Ludo for 2–4 players, four tokens each, six-to-enter, exact home arrival, safe squares, captures, extra turns and terminal victory. Randomness is injected. Finished states expose no further legal actions.

## Purity, checks and tests

Strict TypeScript and ESLint enforce game-core purity. The repository check runs formatting verification, lint, typecheck, tests and Android Metro export. GitHub Actions also runs Chromium end-to-end tests. Phase 4 adds mobile profile-validation tests and a pgTAP RLS suite with two independent authenticated identities. The RLS assertions were executed against the connected Friendly Clash project inside a rollback-only SQL transaction.

## Authority and future integration

When `apps/server` is introduced, the server must supply the authoritative RNG, own match state and validate every submitted player intent. Clients must not generate authoritative dice results or write match results. Social features after Phase 4 must extend profile access deliberately; current profile rows remain owner-only.
