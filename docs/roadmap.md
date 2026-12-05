# Friendly Clash roadmap

This roadmap follows the approved Android-first product mission. Work proceeds one phase at a time; the next phase does not begin without explicit owner approval.

## Product goal

A private social gaming app for invited friends. Players sign in, create profiles, add friends, create private game rooms and play small multiplayer games. Ludo is first; UNO, Carrom and Hide & Seek follow. The platform supports games with per-game limits within an overall 2–10 player range. Match results are saved over time. The experience should feel personal through chat, voice, reactions and small interactions. Android is the primary client.

## Target architecture (owner-approved)

- npm workspaces monorepo.
- `apps/mobile`: Expo + React Native + TypeScript; Android first; Skia, Reanimated, Gesture Handler, Expo Haptics, Fonts and Notifications.
- `apps/cloudflare`: Cloudflare Worker + SQLite-backed Durable Objects for private authoritative multiplayer rooms.
- `apps/server`: original Node.js/TypeScript Colyseus implementation retained as Phase 6 rollback/reference until Cloudflare verification is complete.
- `packages/game-core`: pure TypeScript game modules, shared by mobile and authoritative server; injected RNG; no DOM, timers or ambient randomness in rules.
- `apps/web`: existing PWA/Ludo prototype retained as a working reference; do not extend it.
- Supabase: Auth, Postgres, RLS, profiles, friendships and presence.
- LiveKit: hosted WebRTC voice, introduced later.
- Server owns dice, shuffled decks, hidden hands, hider positions and all authoritative match state.

## Current implementation status (2026-12-05)

- Phase 1 stabilization is complete: token positions, captures and turn outcomes are committed before visual completion; showcase runs reset to an isolated baseline and clear pending demo work/effects; regression tests cover immediate state updates, exact non-six home arrival, showcase isolation and timer cleanup.
- Phase 2 implementation is complete: npm workspaces, a strict TypeScript game-core package, the shared game interface, Classic Ludo rules for 2–4 players, unit/property-style tests, reproducible lockfile installs, ESLint purity restrictions and non-mutating Prettier verification are in place.
- Phase 3 is complete: Expo Android shell, package ID `com.umang.friendlyclash`, design system, reusable components, tabs, haptics, reduced motion, CI checks and preview APK are delivered. Physical-device installation remains distinct from CI export.
- Phase 4 is complete based on the owner's device verification and the documented database authorization checks. No claim is made that a new device test was run as part of the Cloudflare migration.
- Phase 5 implementation and the 23-assertion database authorization suite are complete. The owner confirmed private Realtime configuration. Two-account native presence/friend-flow verification remains part of final integrated Android QA.
- Phase 6 Cloudflare migration code is on `main`. The CI repair was merged in PR [#16](https://github.com/uKg-gta/Friendly-Clash/pull/16); the temporary lockfile repair workflow was then removed in PR [#17](https://github.com/uKg-gta/Friendly-Clash/pull/17). The resulting `main` commit is `7533ebcfc4f5d8e1c23ea002397d6077dc563fd4`, and both Prototype checks and Cloudflare Durable Objects checks passed on that exact commit (push runs 47507610561 and 47507610555). The original Colyseus implementation remains intact in `apps/server` as rollback/reference. No Worker was deployed and no Cloudflare resources or paid services were provisioned.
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

**Status (2026-12-04):** Implementation and database authorization testing are complete. The owner confirmed **Allow public access** is disabled in Supabase Realtime settings. Two-account native online/offline and friend-flow testing is deferred to final integrated Android QA and is not represented as passed.

Acceptance criteria:
- Add friendships for pending requests, accepted relationships and blocks.
- Add by username or share code; accept, decline, remove and block.
- Add online presence through Supabase Realtime.
- Implement Friends UI, requests, search, presence and invite entry points.
- Test authorization and blocked-user behaviour.

## Phase 6 — Rooms and authoritative Ludo server

**Status (2026-12-05):** CI restoration and cleanup are merged. `main` is `7533ebcfc4f5d8e1c23ea002397d6077dc563fd4`; Prototype checks (run 47507610561) and Cloudflare Durable Objects checks (run 47507610555) both passed on that commit. Checkpoint 1B adds platform-independent room transitions in `packages/room-core`, typed and validated messages in `packages/protocol`, and shared tests. Phase 6 remains open: no Worker has been deployed, no live Android multiplayer verification has occurred, and Durable Object hibernation/restore and abuse-boundary coverage are still incomplete.

Architecture and acceptance criteria:
- Preserve the original Colyseus implementation in `apps/server` until Cloudflare replacement passes integrated verification.
- Use a Cloudflare Worker and one SQLite-backed Durable Object per private invite room.
- Verify Supabase identity and read the player's profile under the player's own JWT; never use the service-role key in the Worker.
- Support room creation/join by code, lobby seats, ready states, host-only options, player limits, start, reconnect, turn timers and rejoin.
- Run Ludo through `packages/game-core`; keep platform-independent room transitions in `packages/room-core` and shared client/server wire contracts plus untrusted-input parsing in `packages/protocol`. The Worker owns clocks, randomness, sockets, alarms and persistence; mobile sends typed intents only.
- Clients send intents only; validate every action server-side.
- Test room rules and lifecycle transitions in `packages/room-core`: host permissions/departure, four-player capacity, reconnect grace periods, turn actions, injected timeout handling and alarm scheduling. Test the protocol parser against malformed payloads and the Worker boundary against four-seat rooms and invalid WebSocket intents.
- Still required before closure: Durable Object hibernation/restore and storage recovery, rate-limit enforcement, malformed identity and oversized-message tests, reconnect edge cases under actual sockets, plus live two-account Android verification.
- Require green PR CI for formatting, lint, typecheck, build, unit/integration tests and Chromium E2E. No local execution is claimed where no local runtime was used.
- Deploy only after the Worker passes verification and the owner has a live Android build. Do not provision paid services or exceed Cloudflare free allowances without explicit approval.
- Confirm rollback to Colyseus before removing it.

## Phase 7 — Ludo on mobile

Acceptance criteria:
- Implement the Skia board, tokens, dice, tap-to-move and legal-move highlights.
- Add capture, home, win, sound and haptic feedback.
- Support lobby-to-match-to-result flow, spectators and rejoin.
- Respect reduced motion and accessibility settings.
- Measure performance and record the actual Android device and results.

## Phase 8 — Chat, reactions and interactions

Acceptance criteria:
- Add in-room ephemeral chat unless the owner separately approves persistence.
- Add quick reactions, emoji tray, floating reactions and unread badges.
- Add avatar interactions and rate limiting; support mute and block.
- Test permissions, rate limits and blocked/muted behaviour.

## Phase 9 — Results, stats and history

Acceptance criteria:
- Add `matches` and `match_players` via migrations.
- Only the server can write authoritative results.
- Add played/won/win-rate/streak stats, match history and a simple friends leaderboard.
- Test that clients cannot forge or overwrite results.

## Phase 10 — Voice chat

Acceptance criteria:
- Integrate hosted LiveKit.
- Issue room tokens from the server only.
- Support push-to-talk and open-mic, mute, speaking indicators and microphone permissions.
- Test reconnect and permission-denied flows.
- Keep text chat as fallback when voice is unavailable.

## Phase 11 — Notifications and invites

Acceptance criteria:
- Add push notifications for invites and turns; friend-online notifications remain optional.
- Add deep links to join rooms.
- Add notification settings and test opt-out behaviour.

## Phase 12 — Game 2: UNO

Acceptance criteria:
- Add UNO to game-core for 2–10 players.
- Server owns shuffled deck, hands, draw pile and discard pile.
- Public views never disclose another player's hidden hand; add explicit privacy tests.
- Add mobile play interactions and card animations.

## Phase 13 — Game 3: Carrom

**Owner decision required before implementation:** choose the authoritative physics approach.

Acceptance criteria:
- Document and approve the physics model before coding.
- Add deterministic server-side rules/physics and tests.
- Add mobile board and flick interactions.
- Validate fairness and performance.

## Phase 14 — Game 4: Hide and Seek

**Owner decision required before implementation:** approve real-time design; assess whether the Chhupan Chhupai prototype can be reused.

Acceptance criteria:
- Approve the real-time rules, visibility model and privacy boundaries.
- Server owns hidden positions and validates movement.
- Add game-core/server tests proving hidden positions are not leaked.
- Add mobile UI and reconnect behaviour.

## Phase 15 — Hardening and release

Acceptance criteria:
- Add crash/error reporting and privacy review; no analytics unless separately approved.
- Profile performance, accessibility, offline and reconnect edge cases.
- Prepare store listing assets, privacy policy and data-deletion page.
- Produce Play Store internal-testing AAB and installation/testing instructions.
- Complete release checklist and record known limitations.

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
