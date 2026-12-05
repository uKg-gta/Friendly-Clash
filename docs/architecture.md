# Friendly Clash architecture

## Repository workspaces

The repository uses npm workspaces (`apps/*` and `packages/*`):

- `apps/mobile` is the Android-first Expo/React Native client. It uses Expo SDK 56, React Native 0.85, Expo Router, TypeScript and the Midnight & Gold design system.
- `apps/web` is the existing browser PWA/Ludo prototype. It remains a reference and keeps its independent static deployment through GitHub Pages. Do not extend it.
- `packages/game-core` contains platform-independent TypeScript game contracts and rules.
- `apps/cloudflare` is the additive Cloudflare Worker and SQLite-backed Durable Object room service for private authoritative multiplayer.
- `apps/server` is the original Node.js 22+ TypeScript/Colyseus 0.18 server from Phase 6. It is retained as a rollback/reference implementation until Cloudflare passes integrated verification.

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

## Authoritative rooms and Ludo server (Phase 6)

The original Phase 6 implementation remains in `apps/server`, using Node.js, TypeScript and Colyseus. It is intentionally preserved as the rollback/reference service during the Cloudflare migration.

The replacement implementation is in `apps/cloudflare`. The Worker exposes room creation and WebSocket connection endpoints. It authenticates the Supabase access token with Auth, then reads the caller's own profile through the Data API using the same JWT; no service-role key or Supabase schema change is required.

Each invite code deterministically identifies one SQLite-backed Durable Object. The object persists the lobby snapshot, players/seats, options, authoritative Ludo state, turn deadline and reconnection deadlines in its own SQL storage. Hibernatable WebSockets are accepted through the Durable Object Hibernation API; socket attachment metadata is serialized and restored when the object wakes. Storage alarms drive turn timeouts and reconnection expiry.

The room service reuses `packages/game-core` and delegates deterministic room-state transitions to `packages/room-core`. That package owns immutable room snapshots, lobby/host rules, seat allocation, reconnect deadlines, turn deadlines and timeout transitions. It receives time and randomness as explicit arguments and does not import Cloudflare, Node, browser or timer APIs. `packages/protocol` defines the discriminated client/server message unions and parses untrusted client intents at the transport boundary. The mobile WebSocket adapter sends the same typed `ClientMessage` contract consumed by the Worker and exposes typed server payload callbacks. The Worker remains the only layer with sockets, authentication, SQLite persistence, alarms and cryptographic randomness. The current adapter stores the room code as its reconnection token; reconnect attempts are re-authenticated by Supabase and checked against the Durable Object's stored room membership and reconnect window. This is not a server-issued session-bound token and remains a security/lifecycle item to review before release.

**Verification boundary (2026-12-05):** PRs #16 and #17 restored the repository CI and removed the temporary lockfile workflow. On main `7533ebcfc4f5d8e1c23ea002397d6077dc563fd4`, Prototype checks run 47507610561 and Cloudflare Durable Objects checks run 47507610555 passed. Checkpoint 1B adds pure room-domain and protocol tests, plus Worker integration coverage for four connected seats and malformed intents. This does not replace verification of actual Durable Object hibernation/restore, rate limiting, all socket reconnect/expiry edge cases or live Android networking. No Worker has been deployed, no Cloudflare resource has been provisioned, and no paid plan has been enabled. The service is not yet release-verified.

## Shared game contract

`packages/game-core/src/types.ts` defines `GameModule` with player limits, initial state creation, legal-action lookup, injected randomness, player-scoped public views, terminal-state detection and results.

Rules consume intents and return state/events without side effects. The core does not establish network trust or persistence; the authoritative room server owns state and validates every intent.

## Classic Ludo core

`packages/game-core/src/ludo/board.ts` owns the logical loop, start offsets and safe squares. `ludo.ts` implements Classic Ludo for 2–4 players, four tokens each, six-to-enter, exact home arrival, safe squares, captures, extra turns and terminal victory. Randomness is injected. Finished states expose no further legal actions.

## Purity, checks and tests

Strict TypeScript and ESLint enforce game-core purity. The Colyseus server test suite remains available for the original Phase 6 implementation. The Cloudflare package uses Cloudflare's Vitest integration to exercise Worker routes and Durable Object behavior. Existing Phase 1–5, PWA, mobile, game-core and Worker tests are part of the repository check. Local verification and a live two-account Supabase/Android test against a deployed Worker remain separate gates.
