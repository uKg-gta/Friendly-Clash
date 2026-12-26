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

**Verification boundary (2026-12-06):** Worker `friendly-clash-room-server` is deployed at `https://friendly-clash-room-server.umangghiria90.workers.dev`. Its `LudoRoom` module export is configured as a SQLite-backed Durable Object; the Worker has `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` secret bindings (no service-role key), observability is enabled, and the `workers.dev` subdomain is on. The production smoke workflow confirmed `/health` and confirmed unauthenticated room creation is rejected with HTTP 401. Mobile `app.json` and `.env.example` default to this endpoint. On `main` commit `0a3910e898431d0ebae08ffecc9cac19c73dd2e6`, Cloudflare checks passed with 13 Worker/DO tests, including malformed internal identities, UTF-8 byte-size rejection, rate limiting, real WebSocket reconnect and DO eviction/rehydration; the Prototype workflow also passed full repository checks and Chromium E2E. The latest source bundle includes a UTF-8 byte-counting hardening change but has not yet been promoted; the live Worker is still on the earlier verified bundle. EAS could not create a new Android build because the connected sandbox requires an EAS subscription; no paid build was started. Consequently the live two-account Android match and reconnect test remains outstanding, and Phase 6 is not closed. The original Colyseus server remains intact as rollback/reference.

## Phase 9 match results, stats and history

Phase 9 stores authoritative match outcomes in Supabase. Every room receives a server-generated UUID match ID at creation. The room-core snapshot records the match start time when the host starts the game and the end time when the game finishes or a started match is abandoned. The Worker/DO builds the result payload only from the authoritative room snapshot and the game-core result; mobile clients cannot submit or modify results.

### Result-writer trust boundary

The Worker has no Supabase service-role/secret API key and never calls privileged Supabase REST endpoints. The approved server-to-server exception is one signed HTTPS request to the Supabase Edge Function `record-match-result`:

- The Worker holds `RESULTS_HMAC_SECRET` as a Cloudflare Worker secret. It signs the exact UTF-8 request body together with a timestamp and match UUID.
- The Edge Function holds the same value as `FRIENDLY_CLASH_RESULTS_HMAC_SECRET` in Supabase Function secrets. It verifies the HMAC, enforces a five-minute timestamp window, limits bodies to 32 KiB, and requires the request UUID to equal the payload match ID.
- Only after successful verification does the Edge Function use its Supabase server-side admin client to call `public.fc_record_match_result(jsonb)`. The Supabase secret key remains inside the Edge Function runtime and never reaches the Worker, mobile bundle or repository.
- The database RPC verifies that it is executing as `service_role`, validates the participant set, seats, colours, game, room code, timestamps, stats, winner and placements, then inserts the match and player rows in one transaction.
- A unique match UUID plus an exact-payload idempotency hash makes a repeated result submission safe. A conflicting payload for an already-recorded match ID is rejected.

The Durable Object has a separate SQLite `result_outbox` table, independent of the room snapshot row. It stores the final result before terminal cleanup deletes the room snapshot. Failed Edge Function calls remain in the outbox and retry with backoff using a fresh HMAC timestamp/signature. Successful delivery removes the outbox row. The room alarm scheduler considers both gameplay deadlines and pending result retry deadlines, so delivery continues even after the game-room snapshot has been deleted. The outbox contains only final match-result payloads; it is not a second copy of the live room state.

Old pre-Phase-9 lobby snapshots are assigned a new match UUID when restored, before a future start. A room that was already in progress before Phase 9 is also preserved: on restore it receives a match UUID, keeps its start timestamp unknown (`startedAt: null`) rather than fabricating one, and is recorded if it later finishes or is abandoned. Because persisted results include seated participants, these legacy matches count as played; empty lobbies remain excluded.

### Database access model

- `matches` and `match_players` have RLS enabled. Authenticated clients have SELECT only; they receive no INSERT, UPDATE or DELETE privileges on either table.
- A player can read a match only when their own user UUID appears in that match's `match_players` rows. The history RPC derives the caller from `auth.uid()` and uses a bounded stable cursor page.
- The result-writer RPC is executable only by `service_role`; no public, anon or authenticated execute grant exists.
- Played counts started matches (including abandoned matches). Won and win-rate use finished matches only. Current and best streaks are computed from finished match results; abandoned matches do not award wins and do not break a streak.
- The friends leaderboard RPC returns aggregates for accepted friends only and excludes a relationship if either friend has blocked the other. It does not expose a broad read policy for other players' raw match rows.

Production deployment record (2026-12-08 UTC): the Phase 9 migration is applied to the production Supabase project as migration version `20261208205418`; `record-match-result` is active as Edge Function version 1 with HMAC verification (`verify_jwt=false`); and Cloudflare Worker `friendly-clash-room-server` is deployed as version 6 from `main` commit `e9e49199238fb7b82acd8ac47c5235184eb765fd`, with the `RESULTS_HMAC_SECRET` binding present. Deployment does not by itself prove a signed match result has completed the full Worker → Edge Function → database round trip; that remains an end-to-end QA gate.

## Shared game contract

`packages/game-core/src/types.ts` defines `GameModule` with player limits, initial state creation, legal-action lookup, injected randomness, player-scoped public views, terminal-state detection and results.

Rules consume intents and return state/events without side effects. The core does not establish network trust or persistence; the authoritative room server owns state and validates every intent.

## Classic Ludo core

`packages/game-core/src/ludo/board.ts` owns the logical loop, start offsets and safe squares. `ludo.ts` implements Classic Ludo for 2–4 players, four tokens each, six-to-enter, exact home arrival, safe squares, captures, extra turns and terminal victory. Randomness is injected. Finished states expose no further legal actions.

## Native mobile Ludo board and spectator flow (Phase 7)

The multiplayer Android client renders the authoritative `LudoPublicView` in `apps/mobile/src/features/rooms/LudoBoard.tsx` using React Native Skia. The pure coordinate adapter in `packages/game-core/src/ludo/board-layout.ts` maps the game-core token step values and the existing red/green/yellow/blue start offsets to a 15×15 board. Token taps are enabled only for the active player's legal token indices; the mobile client submits the existing `game_action` intent and never generates dice values, decides captures or mutates match state locally.

The match card keeps lobby, in-progress and finished states in the same room flow. Server `game_events` drive lightweight audio and haptic feedback. A bundled local WAV effect works offline; audio recording and background playback are disabled. Token and dice animations respect the operating-system reduced-motion preference, and legal moves also remain available as labelled accessible controls.

Authenticated spectators connect to the same Durable Object with the read-only spectator query. Spectators do not receive a lobby seat or a player color. The room core creates a public view with an empty legal-action list, and all action endpoints still require membership in the player roster. Match state and events are broadcast to spectators, and the mobile reconnection token preserves spectator mode across reconnects. A player who disconnects can still reclaim their original seat during the existing server reconnect grace period. These viewer tokens remain room-code-derived identifiers rather than server-issued secrets; Supabase authentication and room membership checks remain mandatory.

## Purity, checks and tests

Strict TypeScript and ESLint enforce game-core purity. The Colyseus server test suite remains available for the original Phase 6 implementation. The Cloudflare package uses Cloudflare's Vitest integration to exercise Worker routes and Durable Object behavior. Existing Phase 1–5, PWA, mobile, game-core and Worker tests are part of the repository check. Local verification and a live two-account Supabase/Android test against a deployed Worker remain separate gates.

## Truth or Dare (Phase 18)

`packages/game-core/src/truth-or-dare/` implements a pure, deterministic Truth or Dare rules module for 2–10 players with separate Truth and Dare decks across Light, Medium, and Spicy intensity tiers (16 original safe prompts per intensity/type combination, 96 total). Randomness is injected via `RandomSource` for deck shuffles, reshuffles, and custom prompt insertion.

- Server-authoritative Round Robin tracks active turn ownership, enforces the maximum of 2 consecutive completed Truths per player (`TRUTH_LIMIT_REACHED` forces Dare on the next turn without resetting on Pass), and allocates exactly 2 non-replenishing Pass/Skip tokens per player per session (never negative).
- Completion uses a dedicated Answers Tray separate from Room Chat supporting text responses, Voice completion (`mark_spoken` / Done Speaking via existing LiveKit voice), majority-of-other-players `Completed ✓` confirmations, and Host override (`confirm_completed` with `force: true`). Answer text is wiped on turn advance/pass/end, omitted from broadcast `game_events`, and hidden from spectators in `getTruthOrDareSpectatorView`.
- Host custom prompts (`add_custom_prompt`) are validated server-side for role, type, intensity, length (8–200 chars), control characters, duplicates, and a 30-prompt session cap.
- Truth or Dare is non-competitive: `buildMatchResultPayload` returns `null`, and the additive chronological Supabase migration (`20261225230000_phase18_truth_or_dare_support.sql`) extends only `public.live_rooms`, `private.fc_sync_live_room`, `public.room_invitations`, and `private.fc_send_room_invitation` while reusing the `round_robin` ruleset and leaving competitive match tables and RLS policies untouched.
- Mobile UI (`apps/mobile/src/features/truth-or-dare/TruthOrDareScreen.tsx`) uses Midnight & Gold tokens and preserves the shared four-button HUD (`Chat | React | Voice | More`). Android `versionCode` is incremented to `23` for preview. Production deployment, live Supabase migration apply, and physical Android device QA remain pending.

## Pen Fight (Phase 19)

`packages/game-core/src/pen-fight/` implements a pure, deterministic fixed-timestep 2D oriented rigid-body capsule physics engine for 2–4 players on a wall-less wooden school desk (`PEN_FIGHT_DESK`: `halfWidth = 1.0`, `halfHeight = 0.65`).

- Off-center flicks (`contactOffset` in `[-1, 1]`) apply both linear impulse and angular torque (whip/spin), while dead-center flicks (`contactOffset = 0`) drive straight. Capsule-capsule collision resolution uses closest-points-on-segments with restitution and rotational impulse transfer, plus linear/angular desk friction and edge fall-off detection.
- Rounds follow **Best of 3** (first to 2) or **Best of 5** (first to 3). Four pen styles (`ballpoint`, `gel`, `fountain`, `heavy_metal`) are purely cosmetic with identical mass, inertia, and geometry for fair play.
- Competitive results record via `buildMatchResultPayload` (`flicks`, `knockoffs`, `selfFalls`, `roundsWon`) and the strictly additive Supabase migration (`20261226160000_phase19_pen_fight_support.sql`) extending `matches`, `fc_record_match_result`, `live_rooms`, `fc_sync_live_room`, `room_invitations`, and `fc_send_room_invitation` without altering existing rows or RLS policies.
- Mobile UI (`apps/mobile/src/features/pen-fight/PenFightDeskCanvas.tsx`, `PenFightGameScreen.tsx`) uses React Native Skia to render the wooden school desk, cosmetic pen skins, slingshot aim vector, contact-point spin presets, and 60fps server-keyframe replay while keeping the shared four-button HUD (`Chat | React | Voice | More`) unchanged. Batched with Phase 18 into Android Preview Build 23 (`versionCode: 23`).
