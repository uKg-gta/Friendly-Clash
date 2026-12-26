# Friendly Clash roadmap

This roadmap follows the approved Android-first product mission. Work proceeds one phase at a time; the next phase does not begin without explicit owner approval.

## Product goal

A private social gaming app for invited friends. Players sign in, create profiles, add friends, create private game rooms and play small multiplayer games. Ludo is first, followed by UNO, Carrom, Conversation Cards, Scribble, Guess the Person, Darts, Truth or Dare, and Pen Fight (9 games total). The platform supports games with per-game limits within an overall 2–10 player range. Match results are saved over time. The experience should feel personal through chat, voice, reactions, universal stickers, multi-game audio and small interactions. Android is the primary client.

## Target architecture (owner-approved)

- npm workspaces monorepo.
- `apps/mobile`: Expo + React Native + TypeScript; Android first; Skia, Reanimated, Gesture Handler, Expo Haptics, Fonts and Notifications.
- `apps/cloudflare`: Cloudflare Worker + SQLite-backed Durable Objects for private authoritative multiplayer rooms.
- `apps/server`: original Node.js/TypeScript Colyseus implementation retained as Phase 6 rollback/reference until Cloudflare verification is complete.
- `packages/game-core`: pure TypeScript game modules, shared by mobile and authoritative server; injected RNG; no DOM, timers or ambient randomness in rules.
- `apps/web`: existing PWA/Ludo prototype retained as a working reference; do not extend it.
- Supabase: Auth, Postgres, RLS, profiles, friendships and presence.
- LiveKit: hosted WebRTC voice, introduced in Phase 10.
- Server owns dice, shuffled decks, hidden hands, board state and all authoritative match state.

## Authoritative project status (owner confirmation 2026-12-26)

As of **2026-12-26**, **Phases 1 through 17 are complete, merged into `main`, deployed to production, and owner-verified**. This includes Phase 16 (Scribble, PRs `#79`–`#80`) and Phase 17 (Guess the Person and Darts, PR `#82` plus its mobile UI PR): both are complete and owner-verified on Android Preview Build 22, with their production Supabase migrations applied and the Cloudflare Worker deployed. Phase 18 (Truth or Dare, PR `#86`) is complete in source; its production Supabase migration is applied and its Cloudflare Worker deployment is live for Android Preview Build 23 (`versionCode: 23`). Build 23 APK installation and Android device verification remain pending.

Phase 19 (Pen Fight) is complete in source and batched with Phase 18 for Android Preview Build 23 (`versionCode: 23`). Production Supabase migration `20261226160000_phase19_pen_fight_support` is applied. The Cloudflare Worker is deployed (production version #30, 100% traffic; `GIT_COMMIT_SHA=87c55511df18f01772be008a32209132eb5386c5`); alignment of that annotation to the Build 23 main HEAD, Pen Fight ruleset/skin acceptance gaps, and combined Build 23 Android device verification remain open. Phase 20 remains planned.

| Phase   | Recorded status                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–9B    | Complete — merged into `main` and verified in APK (owner-confirmed 2026-12-10).                                                                                                                                                                                                                                                                                                         |
| 9B2     | Complete — merged into `main` (PR `#42`), live Supabase migrations applied, Cloudflare Worker deployed, and owner-verified (2026-12-14).                                                                                                                                                                                                                                                |
| 10      | Complete — merged into `main` (PR `#43`, `24afe56`), LiveKit Worker secrets configured, native transport/UI polished (PRs `#45`–`#48`), and owner-verified (2026-12-14).                                                                                                                                                                                                                |
| 11      | Complete — backend, deep links, Settings, Android FCM credentials, `expo-notifications` client, and tap-to-room routing merged (PR `#44`, PR `#54`, Build 16 / Preview #9) and owner-verified (2026-12-14).                                                                                                                                                                             |
| 12      | Complete — UNO engine, multi-game Worker/protocol, Royal Lounge mobile UI, full-app integration, and Supabase migration merged (PRs `#56`–`#58`), deployed, and owner-verified on Preview #10 (Build 17, 2026-12-15). Updater sorting fix merged in PR `#59`.                                                                                                                           |
| 13      | Complete — Carrom deterministic 2D physics, 3D/2.5D UI, Rules Book, full-app integration, and Supabase migration merged (PRs `#61`–`#73`), deployed, and owner-verified on Preview #13 (Build 19, 2026-12-23).                                                                                                                                                                          |
| 14      | Complete — `expo-updates` OTA integration (PR `#74`), Conversation Cards 6-pack/300-question social deck game (PR `#75`), Supabase migration `phase14_conversation_cards_support`, and Android Gradle `MaxMetaspaceSize=1024m` fix (PR `#76`) merged, deployed, and owner-verified on Preview #15 (Build 20, 2026-12-24).                                                               |
| 15A–15B | Complete — universal 8-sticker Royal Lounge pack + 14 multi-game offline WAV SFX (PR `#77`, `e1c3dac`) and Conversation Cards dedicated Answers Tray, Blind Reveal default + Host toggle, Ready/Skip/Pass/Voice-Done pacing rules, and Build 21 bump (PR `#78`, `749cb98`) merged, Worker deployed, and recorded verified (2026-12-25).                                                 |
| 16      | **Complete & owner-verified on Android Preview Build 22** — Scribble engine, mobile UI, production Supabase migration applied, and Cloudflare Worker deployed (PRs `#79`–`#80`).                                                                                                                                                                                                        |
| 17      | **Complete & owner-verified on Android Preview Build 22** — Guess the Person (17A, 2P) and Darts (17B, 2P) engines, Worker/protocol wiring, mobile UI, production Supabase migration applied, and Cloudflare Worker deployed (PR `#82` and mobile UI PR).                                                                                                                               |
| 18      | **Complete in source; production Supabase migration applied; Cloudflare Worker deployed for Android Preview Build 23 (`versionCode: 23`)** — Truth or Dare (2–10P), 96 bundled offline prompts, Round Robin, 2-Truth cap, 2 Pass tokens, Answers Tray, custom prompts, mobile UI, and Worker/protocol integration (PR `#86`). Android APK installation and device verification pending. |
| 19      | **Source merged; production backend rollout applied/deployed for Android Preview Build 23 (`versionCode: 23`)** — Pen Fight (2–4P), deterministic oriented capsule physics, Skia wooden desk UI, additive Supabase migration `20261226160000` applied, and Worker version #30 deployed at 100% traffic (`GIT_COMMIT_SHA=87c55511`). Worker SHA alignment to Build 23 main HEAD, ruleset/skin acceptance corrections, and combined APK device QA remain pending. |
| 20      | Planned — Final full-app testing & bug fixes across all 9 games. Begins only after explicit owner authorization.                                                                                                                                                                                                                                                                        |

## History (superseded): Completion record (owner attestation 2026-12-08)

The owner attests that **Phases 1–7B are complete and verified** as of 2026-12-08. This is an owner attestation; no Android device models, test measurements or performance measurements are recorded here.

| Phase | Recorded status (superseded 2026-12-10)                                                                                                                                             |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–4   | Complete; previously recorded as complete in the phase history below.                                                                                                               |
| 5     | Complete — owner-attested 2026-12-08.                                                                                                                                               |
| 6     | Complete — owner-attested 2026-12-08.                                                                                                                                               |
| 7     | Complete — owner-attested 2026-12-08.                                                                                                                                               |
| 7B    | Complete — owner-attested 2026-12-08.                                                                                                                                               |
| 8     | Merged in PR #30; production migration applied and Worker deployed. The owner waived physical-device QA on 2026-12-08. The unverified device-level checks are listed under Phase 8. |
| 9     | Merged in PR #33 and deployed (production migration, Supabase Edge Function and Cloudflare Worker). Real-match end-to-end result delivery and Android device QA remain open.        |
| 9B    | Planning recorded from the owner's 2026-12-09 decision. Checkpoint 1 proposal is awaiting explicit approval; implementation has not started.                                        |
| 9B2   | Scheduled after Phase 11; must not start until Phase 11 is complete and the owner explicitly authorizes it.                                                                         |

The 2026-12-10 owner confirmation supersedes the earlier pending/open wording for Phases 8, 9, and 9B and supersedes the earlier Phase 9B2 ordering. No device model or measurement is implied by the owner confirmation.

## History (superseded): Current implementation status (2026-12-06)

- Phase 1 stabilization is complete: token positions, captures and turn outcomes are committed before visual completion; showcase runs reset to an isolated baseline and clear pending demo work/effects; regression tests cover immediate state updates, exact non-six home arrival, showcase isolation and timer cleanup.
- Phase 2 implementation is complete: npm workspaces, a strict TypeScript game-core package, the shared game interface, Classic Ludo rules for 2–4 players, unit/property-style tests, reproducible lockfile installs, ESLint purity restrictions and non-mutating Prettier verification are in place.
- Phase 3 is complete: Expo Android shell, package ID `com.umang.friendlyclash`, design system, reusable components, tabs, haptics, reduced motion, CI checks and preview APK are delivered. Physical-device installation remains distinct from CI export.
- Phase 4 is complete based on the owner's device verification and the documented database authorization checks. No claim is made that a new device test was run as part of the Cloudflare migration.
- Phase 5 implementation and the 23-assertion database authorization suite are complete. The owner confirmed private Realtime configuration. Two-account native presence/friend-flow verification remains part of final integrated Android QA.
- Phase 6 Cloudflare deployment is provisioned on 2026-12-06. Worker `friendly-clash-room-server` is live at `https://friendly-clash-room-server.umangghiria90.workers.dev`, with the `LudoRoom` SQLite Durable Object export, Supabase URL/publishable-key secret bindings and observability enabled. Main-branch smoke tests confirmed `/health` and HTTP 401 for unauthenticated room creation. The mobile app config and `.env.example` now default to this endpoint. On `main` commit `0a3910e898431d0ebae08ffecc9cac19c73dd2e6`, Cloudflare Durable Objects checks passed with 13 tests and Prototype checks passed including Chromium E2E. Added coverage includes malformed identities, UTF-8 message-size limits, per-socket rate limiting, live WebSocket reconnect and Durable Object eviction/rehydration. The original Colyseus server remains intact as rollback/reference. Phase 6 stays open pending promotion of the latest UTF-8 byte-limit bundle to production and live two-account Android verification. No new APK was built: the connected EAS sandbox requires an EAS subscription; the existing preview APK therefore does not yet prove this Cloudflare endpoint works on-device. No paid Cloudflare plan or add-on was enabled.
- Existing GitHub Pages deployment remains unchanged.

## Phase 2 — Monorepo and shared game core

**Status:** Complete.

Acceptance criteria:

- Convert repository to npm workspaces without breaking the existing `apps/web` PWA.
- Add strict TypeScript configuration, ESLint and Prettier.
- Create `packages/game-core` and the approved common game interface.
- Port Classic Ludo rules as pure TypeScript; Duo remains explicitly provisional until validated.
- Add unit and property-style tests (termination, token-count invariants and rule invariants).
- CI installs and tests all workspaces. Preserve the legacy web app as-is unless consuming the package is demonstrably safer.

## Phase 3 — Design system and Android shell

**Status:** Complete. Android preview APK built successfully; physical-device installation must be reported separately.

Acceptance criteria:

- Scaffold `apps/mobile` with Expo, React Native and TypeScript.
- Implement the approved Midnight & Gold tokens, selected typeface, spacing, accessible controls and reusable UI components.
- Implement Home, Games, Friends and Profile tabs.
- Add haptic and motion presets, including reduced-motion support.
- Add a development-only style gallery.
- Produce an EAS preview APK and document exact installation steps. **Previously delivered:** [Friendly Clash 0.1.0 preview APK](https://expo.dev/artifacts/eas/gGjqHWqx4l-y1v5sVQvEkYQnfnQCswtphAv11yJ_k80.apk).

## Phase 4 — Accounts and profiles

**Status:** Complete based on owner confirmation and database verification.

Acceptance criteria:

- Add Supabase schema through checked-in migrations: profiles with unique username, display name, avatar and creation timestamp.
- Apply and test RLS using at least two test users.
- Implement sign-in, onboarding, profile creation/editing, avatar selection and sign-out.
- Implement account deletion and the user-facing deletion path.
- Keep secrets out of Git; provide `.env.example` and setup instructions.

## Phase 5 — Friends and presence

**Status:** Complete — owner-confirmed 2026-12-10 (previously owner-attested 2026-12-08).

**History (superseded):** On 2026-12-04, implementation and database authorization testing were complete. The owner confirmed **Allow public access** was disabled in Supabase Realtime settings. The earlier record deferred two-account native online/offline and friend-flow testing to final integrated Android QA; the 2026-12-08/2026-12-10 owner confirmations supersede that open status.

Acceptance criteria:

- Add friendships for pending requests, accepted relationships and blocks.
- Add by username or share code; accept, decline, remove and block.
- Add online presence through Supabase Realtime.
- Implement Friends UI, requests, search, presence and invite entry points.
- Test authorization and blocked-user behaviour.

## Phase 6 — Rooms and authoritative Ludo server

**Status:** Complete — owner-confirmed 2026-12-10 (previously owner-attested 2026-12-08).

**History (superseded):** On 2026-12-06, the Cloudflare Worker was deployed at `https://friendly-clash-room-server.umangghiria90.workers.dev`; its `LudoRoom` class was exported as a SQLite-backed Durable Object and its two required Supabase secret bindings were configured. Main-branch smoke checks passed for `/health` and unauthenticated room creation (401). Mobile app configuration defaulted to the deployed Worker. On `main` commit `0a3910e898431d0ebae08ffecc9cac19c73dd2e6`, Cloudflare checks passed (13 tests, including malformed internal identities, UTF-8 oversized payloads, rate limiting, actual socket reconnect and object eviction/rehydration) and Prototype checks passed, including repository checks and Chromium E2E. The historical record said the latest UTF-8 byte-count guard had not yet been promoted and left Android match/reconnect verification open. The 2026-12-08/2026-12-10 owner confirmations supersede the phase status; they do not add device models or measurements to this roadmap.

Architecture and acceptance criteria:

- Preserve the original Colyseus implementation in `apps/server` until Cloudflare replacement passes integrated verification.
- Use a Cloudflare Worker and one SQLite-backed Durable Object per private invite room.
- Verify Supabase identity and read the player's profile under the player's own JWT; never use the service-role key in the Worker.
- Support room creation/join by code, lobby seats, ready states, host-only options, player limits, start, reconnect, turn timers and rejoin.
- Run Ludo through `packages/game-core`; keep platform-independent room transitions in `packages/room-core` and shared client/server wire contracts plus untrusted-input parsing in `packages/protocol`. The Worker owns clocks, randomness, sockets, alarms and persistence; mobile sends typed intents only.
- Clients send intents only; validate every action server-side.
- Test room rules and lifecycle transitions in `packages/room-core`: host permissions/departure, four-player capacity, reconnect grace periods, turn actions, injected timeout handling and alarm scheduling. Test the protocol parser against malformed payloads and the Worker boundary against four-seat rooms and invalid WebSocket intents.
- **History (superseded):** The 2026-12-06 status listed Durable Object hibernation/restore and storage recovery, rate-limit enforcement, malformed identity and oversized-message tests, actual-socket reconnect edge cases, and live two-account Android verification as open gates. The 2026-12-08/2026-12-10 owner confirmations supersede that open Phase 6 status.
- Require green PR CI for formatting, lint, typecheck, build, unit/integration tests and Chromium E2E. No local execution is claimed where no local runtime was used.
- Deploy only after the Worker passes verification and the owner has a live Android build. Do not provision paid services or exceed Cloudflare free allowances without explicit approval.
- Confirm rollback to Colyseus before removing it.

## Phase 7 — Ludo on mobile

**Status:** Complete — owner-confirmed 2026-12-10 (previously owner-attested 2026-12-08).

**History (superseded):** On 2026-12-06, the native Skia board, server-driven token rendering, legal-move selection, dice feedback, audio/haptics, reduced-motion handling, match results and authenticated read-only spectator flow were implemented in the mobile/Cloudflare source. Focused board-layout, room-core and Durable Object spectator tests had been added. The prior status kept Phase 7 open pending CI, an updated Android build and named-device verification. The 2026-12-08/2026-12-10 owner confirmations supersede that status; this roadmap does not record device models or measurements.

Acceptance criteria:

- Implement the Skia board, tokens, dice, tap-to-move and legal-move highlights.
- Add capture, home, win, sound and haptic feedback.
- Support lobby-to-match-to-result flow, spectators and rejoin.
- Respect reduced motion and accessibility settings.
- Measure performance and record the actual Android device and results.

## Phase 7B — Ludo experience redesign

**Status:** Complete — owner-confirmed 2026-12-10 (previously owner-attested 2026-12-08).

**History (superseded):** Previously recorded as planned and owner-approved as the next product-design milestone, with design direction and detailed screens to be agreed before implementation. That planned status is superseded by the 2026-12-08/2026-12-10 owner confirmations.

**Goal:** Rebuild the Ludo player experience from the ground up because the current Ludo presentation and gameplay UX are not acceptable as the final product.

Scope and acceptance criteria:

- Redesign the complete Ludo experience, not just the board: pre-game entry and lobby presentation, in-match screen, board, player areas, dice, tokens, turn/action feedback, menus, pause/settings, match results and rematch/exit flows.
- Establish a coherent visual direction, design system and interaction principles before implementation; validate key screens and gameplay states before building them.
- Deliver a polished, mobile-first Android experience with responsive layouts for supported screen sizes.
- Rework board geometry, token presentation, dice interactions, movement/capture/home/win animations, transitions, sound and haptic feedback as one consistent experience.
- Make turn ownership, legal actions, current player status, player identity and match progress immediately understandable.
- Preserve accessibility, readable contrast, touch target sizing, reduced-motion support and performance on real Android devices.
- Preserve and integrate with the existing authentication, profiles, friends, room/lobby lifecycle, Cloudflare Durable Objects, Supabase and authoritative game rules. Do not rewrite or weaken the multiplayer backend merely to achieve the redesign.
- Keep server-authoritative dice, moves, captures, turn order and match outcomes; the redesigned client must continue sending validated intents rather than deciding game state.
- Add or update visual, interaction, game-state and regression tests. Verify reconnect, spectator, capture, home, victory and result flows after the redesign.
- Complete an updated Android build and record real-device verification before marking the phase complete.

**Out of scope:** Replacing the backend architecture, changing the approved multiplayer authority model, or starting Phases 8–15 as part of this redesign.

## Phase 8 — Chat, reactions and interactions

**Status:** Complete — merged into `main` and tested in the new APK (owner-confirmed 2026-12-10).

**History (superseded):** Merged in PR #30. The production migration was applied and the Cloudflare Worker was deployed. The owner waived physical-device QA on 2026-12-08, with live two-device chat/reaction/mute/block/lifecycle checks previously listed as unverified. The 2026-12-10 owner confirmation supersedes that pending status without adding device models or test measurements.

Acceptance criteria:

- Add in-room ephemeral chat unless the owner separately approves persistence.
- Add quick reactions, emoji tray, floating reactions and unread badges.
- Add avatar interactions and rate limiting; support mute and block.
- Test permissions, rate limits and blocked/muted behaviour.

## Phase 9 — Results, stats and history

**Status:** Complete — merged into `main` and tested in the new APK (owner-confirmed 2026-12-10).

**History (superseded):** Merged in PR #33 and deployed (production migration, `record-match-result`, and Cloudflare Worker with HMAC secret binding). Real-match end-to-end result delivery and Android device QA were previously listed as open in `docs/qa/phase-9.md` and `docs/qa/phase-9-smoke.md`; the 2026-12-10 owner confirmation supersedes that open status without adding device models or measurements.

Acceptance criteria:

- Add `matches` and `match_players` via migrations.
- Only the server can write authoritative results.
- Add played/won/win-rate/streak stats, match history and a simple friends leaderboard.
- Test that clients cannot forge or overwrite results.

## Phase 9B — Redesigned UI integration and truthful feature availability

**Status:** Complete — merged into `main` and tested in the new APK (owner-confirmed 2026-12-10).

**History (superseded):** Implementation completed on the dedicated branch with repository CI passing on 2026-12-09 (formatting, lint, typecheck, build, unit/integration tests, Android export and Chromium E2E). Android device installation/visual QA was previously listed as pending; the 2026-12-10 owner confirmation supersedes that pending status without adding device models or measurements.

**Prototype references:** `docs/reference/prototypes/app-pages/Friendly_Clash___Redesigned_Mobile_Prototype.html` and the six accompanying screenshots. Preserve the prototype's Midnight & Gold design and buttons while connecting only functionality that already exists. Do not invent backend behaviour or display fake data.

**Core rules:**

- For features that do not exist yet, retain the visual design as a UI-only stub in one of these truthful states: disabled with a `Soon` badge and no press handler/network call/toast; an honest empty state with no invented rows; or omitted data text while preserving layout space.
- Never show mock names, rooms, counts, activity, last-seen values, mutual friends or statistics. Real data only.
- Existing working flows must remain connected to their real implementations. In particular, preserve the existing room create/join flows, supported 2/3/4-player and turn-timer options, real presence, friend request/accept/decline/remove/block/unblock/cancel-request actions, real leaderboard and match statistics/history, sign-out/delete-account, photo upload, and existing sound/haptics settings.
- Games/Home: Quick Clash ruleset disabled with `Soon`; allow-spectators toggle visible but locked, with a caption describing current behaviour; UNO and `+ More` disabled with `Soon`; "Live in your circle" shows `0 open` and an honest empty state; build the live-room join/watch row as a reusable component but do not render mock rooms. Keep the existing supported player-count and turn-timer options. Home create/join and online count use existing flows and real presence. Replace the Quick Clash label with 3D Ludo or a neutral game-night label. Disable UNO "Notify me" until its dependency exists.
- Friends: retain real leaderboard and existing friend actions, placing less-frequent actions in a menu/sheet if needed. Show only real Online/Offline status; Offline must be muted grey, not green. Omit mutual-friend and last-seen/activity text. Disable invite-to-room with `Soon`. Use a generic username/friend-code search hint, not sample accounts. Friend-code action opens the existing native Share sheet; do not add a clipboard dependency without approval. Keep the Friends tab dot hidden until a real lightweight pending-request count exists.
- Profile: keep real match history, streaks, wins, sign-out and delete-account. Matches, win rate and Friends tiles use real data. Hide the unsubstantiated Verified Player chip. Disable avatar presets with `Soon`, while keeping photo upload working.
- Settings: keep existing sound and haptics controls. Disable Room Invite Alerts with a `Soon` explanation that notifications are required. Disable Low-Data Mode with `Soon`. Show actual diagnostics, never prototype sample values.
- On the match screen, keep the real 3D Ludo board, chat and reactions connected to actual room state. Player names, reconnect status, timers, chat messages and seats must come from the room. Voice control is a future Phase 10 feature and stays disabled with `Soon`.

**Important backend verification — spectators:** The earlier checkpoint review found that authenticated read-only spectator sessions already exist, including non-seated users joining after a match starts. However, the Phase 9B `RoomSnapshot` and `LobbyView` did not contain a room-level `allowSpectators` setting, and the server did not enforce a host-controlled spectator permission. This was addressed in Phase 9B2.

**Reusable stub architecture:**

- Build reusable `ComingSoonControl`, `EmptyCollection` and `LiveRoomRow` patterns.
- Gate unavailable features with central availability flags (for example, `quickClash.available = false`). Unavailable controls must have disabled accessibility state, no `onPress`, no network call and no success-looking toast. The same component should expose the real action later without redesign.
- Record every stub in `docs/redesign-stubs.md` with screen, element, intended behaviour, required backend dependencies (tables, RPCs, protocol or game rules) and dependent phase. Add the same stub list to `docs/backlog.md`.
- Add tests proving stubs are inert and keep existing tests green.

**Delivery and checkpoint guardrails:**

- Work on a dedicated branch and PR; require green checks.
- Android `versionCode` target: 14.
- Checkpoint 1 was approved by the owner on 2026-12-09. The stub inventory and dependency decisions are recorded in `docs/redesign-stubs.md`; no icon-library or clipboard dependency was added. Space Grotesk was already declared in the mobile workspace and is used with the existing font setup.
- Report after each checkpoint and stop for explicit owner approval before proceeding to another phase.
- Do not start Phase 9B2 work during Phase 9B.

## Phase 9B2 — Backend for redesign features

**Status:** Complete and owner-verified (2026-12-14). Merged into `main` (PR #42, `ad956d1`, 3/3 CI checks green); live Supabase migrations `20261210140000_phase9b2_redesign_backend` and `20261210141000_phase9b2_grant_verified_guard_trigger` applied and Cloudflare Worker deployed.

**Scope:**

1. Quick Clash ruleset (two-token finish): `packages/game-core` variant (`classic` | `quick_clash`), room options, protocol validation, Durable Object enforcement, match result metadata, mobile selector, and tests.
2. Server-enforced `allowSpectators` room option: `RoomSnapshot`/`LobbyView`/protocol option, Worker `POST /api/rooms` & Durable Object join enforcement (`4403 SPECTATORS_DISABLED`), active spectator kick when disabled in lobby, mobile switch, and tests.
3. Friends' live-room discovery ("Live in your circle") with friendship/block-aware privacy rules (`live_rooms` table + `sync_live_room`, `remove_live_room`, `get_friends_live_rooms` RPCs).
4. Friend activity, last seen and mutual friends (`get_friend_social_details`, `touch_my_activity`, `set_my_privacy_settings` with `share_activity` privacy opt-out) and in-app room invitations (`room_invitations` table + `send_room_invitation`, `get_my_room_invitations`, `respond_room_invitation` RPCs, ready for Phase 11 push/deep-link delivery).
5. UNO "Notify me" and Room Invite Alerts persisted in `notification_preferences` (`get_my_notification_preferences`, `update_my_notification_preferences` RPCs; push delivery wired in Phase 11).
6. Low-Data Mode (`LowDataModeContext`, persisted in SecureStore; skips remote avatar downloads and throttles background refresh), Verified Player badge (owner-approved Option A: admin-only `profiles.is_verified` column guarded by DB trigger `trg_profiles_guard_is_verified`), curated avatar presets (`profiles.avatar_preset` + `set_my_avatar_preset`), and Friends tab pending-request badge (`get_pending_friend_request_count`).

## Phase 10 — Voice chat

**Status:** Merged into `main` (PR #43, `24afe56`, 3/3 CI checks green). Server-side LiveKit HS256 JWT token issuance (`POST /api/rooms/:code/voice-token`), participant/role enforcement (spectators listen-only), mobile controller (`push_to_talk` / `open_mic`, mute, speaking indicators, `expo-audio` microphone permission, reconnect, text-chat fallback), and unit/Worker tests are complete. Cloudflare Worker is deployed, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are configured as Worker Secrets, and Phase 10 is owner-verified (2026-12-14).

Acceptance criteria:

- Integrate hosted LiveKit.
- Issue room tokens from the server only.
- Support push-to-talk and open-mic, mute, speaking indicators and microphone permissions.
- Test reconnect and permission-denied flows.
- Keep text chat as fallback when voice is unavailable.

## Phase 11 — Notifications and invites

**Status:** Complete and owner-verified (2026-12-14). Backend (`public.push_tokens`, `notification_preferences`, `send-push-notification` Edge Function), `friendlyclash://room/:code` deep links, and Settings opt-out toggles merged in PR #44 (`945b968`). Native Android push client (`expo-notifications`, `expo-device`, `withOptionalGoogleServices.cjs`, `NotificationsContext`, sign-out token unregistration, tap-to-room routing, and Settings push status UI) merged in PR #54 (`2208ec9`, Build 16 / Preview #9) with Firebase FCM v1 credentials configured. Core push delivery and room invites are verified; optional `turn_alert` and `friend_online` triggers remain deferred.

Acceptance criteria:

- Add push notifications for invites and turns; friend-online notifications remain optional.
- Add deep links to join rooms.
- Add notification settings and test opt-out behaviour.

## Phase 12 — Game 2: UNO

**Status:** Complete and owner-verified (2026-12-15) on Preview #10 (`preview-10-1`, Build 17). Engine, multi-game room/protocol/Cloudflare backend, Royal Lounge mobile UI (`Dark Luxe` default finish, `2-Tap` default play gesture, shared bottom social bar), full-app integration (Home, Live Circle, Profile match history/stats, Settings), and Supabase multi-game migration (`20261214180000_phase12_uno_multi_game_support`) merged across PRs #56–#58 (`ca1fec6`, `7f2a17f`, `6ada84f`) and deployed to production.

Acceptance criteria:

- Add UNO to game-core for 2–10 players.
- Server owns shuffled deck, hands, draw pile and discard pile.
- Public views never disclose another player's hidden hand; add explicit privacy tests.
- Add mobile play interactions and card animations.

## Phase 13 — Game 3: Carrom

**Status:** Complete and owner-verified (2026-12-23) on Preview #13 (`preview-13-1`, Build 19). Deterministic 2D rigid-body physics engine (`Classic` + `Freestyle`), 3D/2.5D Carrom UI with slingshot aiming and shared 4-button social HUD, multi-game room/protocol/Cloudflare backend, and Supabase migration (`20261215120000_phase13_carrom_multi_game_support`) deployed to production.

Acceptance criteria:

- Document and approve the physics model before coding.
- Add deterministic server-side rules/physics and tests.
- Add mobile board and flick interactions (retaining the shared bottom social bar).
- Validate fairness and performance.

## Phase 14 — Game 4: Conversation Cards

**Status:** Complete and owner-verified (2026-12-24) on Preview #15 (`preview-15-1`, Build 20, PRs `#74`–`#76`). Flamingo-inspired social conversation card game for 2–10 players with 6 bundled offline packs (300 original questions across Light, Medium, and Deep tiers), Group Discussion & Round Robin modes, authoritative server deck with `expectedCardId` race guard, swipeable Royal Lounge card UI with local favorites and shared 4-button social HUD, `expo-updates` OTA support, Gradle `MaxMetaspaceSize=1024m` fix, and additive Supabase migration (`20261223225343_phase14_conversation_cards_support`) for live circle rooms and room invitations (competitive match tables untouched).

Acceptance criteria:

- Confirm the selected game, rules and visual direction with the owner before coding.
- Add pure TypeScript game-core logic, server-authoritative room/protocol handling and focused tests.
- Add mobile UI (retaining the shared bottom social bar), reconnect behaviour and additive live-room/invite support.

## Phase 15 — Cross-Game Polish: Universal Stickers, Multi-Game Audio & Conversation Cards Upgrades (15A & 15B)

**Status:** Complete and recorded verified (2026-12-25, Build 21, PRs `#77`–`#78`, `749cb98`).

- **Phase 15A (PR `#77`, `e1c3dac`):** Replaced Ludo-only stickers with a universal 8-sticker Royal Lounge pack working across all games and added 14 synthesized offline WAV sound effects wired across Ludo, UNO, Carrom, Conversation Cards, and social events.
- **Phase 15B (PR `#78`, `749cb98`):** Added a dedicated Card Answers Tray below the question card on `ConversationCardsScreen` (keeping the 4-button bottom social HUD `Chat | React | Voice | More` unchanged), Blind Reveal as default in every mode with a Host toggle to Instant Reveal, distinct Next vs Skip pacing rules (Ready-check + Mutual Skip Vote in Group Discussion; Answer or Voice Done Speaking + 3 Pass Tokens per player in Round Robin; Host Force Next override), Conversation Cards sound cues, and Android `versionCode` bump to `21`.

## Phase 16 — Game 5: Scribble (Draw & Guess)

**Status:** Complete & owner-verified on Android Preview Build 22 (`versionCode: 22`; PRs `#79` and `#80` merged); production Supabase migration `20261224190000_phase16_scribble_support` applied and Cloudflare Worker deployed.

Acceptance criteria:

- Support 2–10 players on the existing Cloudflare `LudoRoom` Durable Object with server-authoritative secret word assignment (never leaked in guesser public views) and 3-word drawer selection each turn.
- Stream compact batched stroke coordinates (`stroke_start`, `stroke_points`, `stroke_end`, `undo`, `clear`) over WebSocket with smooth mobile canvas rendering (Skia/SVG) and shared 4-button bottom social HUD.
- Provide a bundled offline word bank (Easy / Medium / Hard, with optional Indian/Hinglish pack) and a dedicated Guess input tray below the canvas (separate from Room Chat) with close-guess hints and masked correct guesses.
- Add time-weighted scoring for guessers and drawer, additive Supabase migration for live rooms/invites/match history, sound cues, and focused tests.

## Phase 17 — Games 6 & 7: Guess the Person (17A) and Darts (17B)

**Status:** Complete & owner-verified on Android Preview Build 22 (`versionCode: 22`, batched with Phase 16 Scribble); production Supabase migration `20261225140000_phase17_guess_person_darts_support` applied and Cloudflare Worker deployed. Both are 2-player games.

### Phase 17A — Guess the Person (2 Players)

Acceptance criteria:

- Bundle 24 original illustrated character tiles with distinct visual traits (glasses, hats, facial hair, accessories, hair color) for offline rendering with no third-party copyright risk.
- Server assigns each player's secret character without leaking it in public views.
- Support Yes/No questioning via live Voice or a structured Ask / Yes / No tray, local tap-to-flip board elimination, and authoritative final Guess resolution while keeping the shared 4-button social HUD.

### Phase 17B — Darts (2 Players)

Acceptance criteria:

- Support **301 / 501** countdown (3 darts per visit) and quick **High Score (3 rounds)** modes.
- Implement skill-based moving crosshair or 2-step aim-and-release input on mobile (`{ aimX, aimY, releaseTiming }`) with deterministic server-authoritative dartboard segment scoring (single, double, triple, bullseye).
- Render a Royal Lounge dartboard with dart-stick audio cues, additive Supabase support, shared 4-button social HUD, and focused tests.

## Phase 18 — Game 8: Truth or Dare

**Status:** Complete in source; production Supabase migration applied; Cloudflare Worker deployed for Android Preview Build 23 (`versionCode: 23`); Android APK installation and device verification pending.

Acceptance criteria:

- Support 2–10 players reusing the Conversation Cards offline deck architecture with Light / Medium / Spicy intensity tiers and shared 4-button social HUD.
- Server-authoritative Round Robin active-player selection, Truth vs Dare choice with anti-dodge limit (max 2 consecutive Truths), and 2 non-replenishing Pass/Skip tokens per player.
- Dedicated text Answers Tray or Voice completion (`Done Speaking`) with group/Host **Completed ✓** confirmation, validated host custom prompts, audio cues, and additive Supabase live-room/invite support.

## Phase 19 — Game 9: Pen Fight

**Status:** Source merged and batched with Phase 18 for Android Preview Build 23 (`versionCode: 23`). Production Supabase migration `20261226160000_phase19_pen_fight_support` is applied. Production Cloudflare Worker version **#30** (`f03be644-4f2e-4df5-b33d-35d584a57fea`) is deployed with **100% traffic**. The deployed Worker currently reports `GIT_COMMIT_SHA=87c55511df18f01772be008a32209132eb5386c5`; aligning that annotation to the Build 23 main HEAD remains open. Production smoke checks passed from the post-merge main CI run: `GET /health` returned the expected Cloudflare Durable Objects provider and unauthenticated `POST /api/rooms` returned `401`. Combined Build 23 APK installation and Android device verification remain pending.

**Production data verification (2026-12-26):** The Phase 19 migration was applied from the checked-in SQL and its Supabase history version aligned to `20261226160000`. Counts were unchanged before/after: `matches=19`, `match_players=38`, `live_rooms=0`, `room_invitations=27`. Existing RLS policies were preserved.

Acceptance criteria:

- Implement deterministic fixed-timestep 2D oriented rigid-body capsule physics with spin (angular velocity) on a wall-less wooden school desk; support 2–4 players, off-center torque, and straight dead-center flicks.
- Provide `classic` (**First to 3**) and `quick` (**First to 2**) rulesets, with competitive match-result payload recording.
- Include four purely cosmetic pen skins: **Classic Blue**, **Royal Gold**, **Gel Black**, and **Fountain Emerald**; keep the fixed four-button bottom social HUD (`Chat | React | Voice | More`) unchanged across all games; include wooden desk impact/clack SFX and deterministic physics tests.

**Source acceptance gap found during the Build 23 audit:** Current source still exposes `best_of_3` (First to 2) / `best_of_5` (First to 3) and the cosmetic labels Ballpoint / Gel / Fountain / Heavy Metal. Those do not match the required `classic` / `quick` naming or the four requested skin names and must be corrected before the Build 23 APK is considered ready.

## Phase 20 — Final Full-App Testing and Bug Fixes

**Scope note (updated 2026-12-25):** Previously scheduled as Phase 15; shifted to Phase 20 after expanding the hub to 9 games. Focus exclusively on full-app testing and fixing any bugs found across all games and core flows. **No final launch or store release for now.**

Acceptance criteria:

- Run end-to-end QA across all 9 implemented games (Ludo, UNO, Carrom, Conversation Cards, Scribble, Guess the Person, Darts, Truth or Dare, Pen Fight), accounts, friends, rooms, voice/chat/stickers/SFX, notifications, and the APK/OTA updaters.
- Profile performance, memory (3D + Skia + audio), accessibility, offline, and reconnect edge cases on real Android devices.
- Clean up non-blocking Supabase security/performance advisor warnings while keeping competitive match tables and RLS intact.
- Fix any bugs, regressions, or UX friction uncovered during testing and record known limitations.

## Definition of done for every phase

- Tests pass locally and in CI; new logic has focused tests.
- State which Android emulator/device was used; do not claim device verification if none was available.
- No secrets in the repository; update `.env.example`.
- Update `docs/architecture.md` and this roadmap when architecture or phase status changes.
- Push the phase completion tag `phase-N-done` only after all criteria are met.
- Send one report of at most 12 lines and stop for explicit approval before starting the next phase.

## Delivery guardrails

- One approved phase at a time; no scope creep.
- Preserve the existing GitHub Pages deployment of `apps/web` until the owner explicitly approves otherwise.
- Never force-push, rewrite history or delete branches/tags.
- Never commit secrets or claim tests/device checks that were not actually run.
- Record out-of-scope ideas in `docs/backlog.md` rather than implementing them.
