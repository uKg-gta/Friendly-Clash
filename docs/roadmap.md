# Friendly Clash roadmap

This roadmap follows the approved Android-first product mission. Work proceeds one phase at a time; the next phase does not begin without explicit owner approval.

## Product goal

A private social gaming app for invited friends. Players sign in, create profiles, add friends, create private game rooms and play small multiplayer games. Ludo is first; UNO, Carrom and Hide & Seek follow. The platform supports games with per-game limits within an overall 2–10 player range. Match results are saved over time. The experience should feel personal through chat, voice, reactions and small interactions. Android is the primary client.

## Target architecture (owner-approved)

- npm workspaces monorepo.
- `apps/mobile`: Expo + React Native + TypeScript; Android first; Skia, Reanimated, Gesture Handler, Expo Haptics, Fonts and Notifications.
- `apps/server`: Node + TypeScript + Colyseus authoritative rooms.
- `packages/game-core`: pure TypeScript game modules, shared by mobile and server; injected RNG; no DOM, timers or ambient randomness in rules.
- `apps/web`: existing PWA/Ludo prototype retained as a working reference; do not extend it.
- Supabase: Auth, Postgres, RLS, profiles, friendships and match history.
- LiveKit: hosted WebRTC voice, introduced late.
- Server owns dice, shuffled decks, hidden hands, hider positions and all authoritative match state.

Every game module implements:
`id, minPlayers, maxPlayers, createInitialState(options), getLegalActions(state, playerId), applyAction(state, action, rng) -> { state, events }, getPublicView(state, playerId), isFinished(state), getResult(state)`.

## Phase 0 — Audit and plan

**Scope:** repository inspection and documentation only; no application-code changes.

Acceptance criteria:
- Inspect source, tests, CI, deployment workflow and existing docs.
- Record test status and clearly distinguish local test execution from GitHub Actions results.
- Audit the requested Ludo stabilization checklist: pure rules/no DOM, animation-independent logical state, injected dice RNG, stale-callback protection after reset, isolated showcase starts, controller formatting, and a real non-six exact-home-arrival test.
- Document current architecture, gaps, risks and decisions.
- Add this roadmap and update `docs/decisions.md`.
- Ask the owner to decide server hosting, sign-in methods, final app display name and Android package ID.

## Phase 1 — Finish existing Ludo stabilization

**Scope:** behaviour-preserving fixes only; no new gameplay features.

Acceptance criteria:
- Complete every unfinished stabilization item recorded in Phase 0.
- Keep logical game state independent from visual animation completion; animation may interpolate presentation only.
- Keep dice RNG injectable and stale callbacks harmless after reset.
- Make each showcase begin from a known, isolated state and clean up its timers/effects.
- Format `game-controller.js` consistently.
- Add focused regression tests, including exact non-six home arrival and showcase isolation.
- Existing PWA and all current tests remain green.

## Current implementation status (2026-12-04)

- Phase 1 stabilization is complete: token positions, captures and turn outcomes are committed before visual completion; showcase runs reset to an isolated baseline and clear pending demo work/effects; regression tests cover immediate state updates, exact non-six home arrival, showcase isolation and timer cleanup.
- Phase 2 implementation is complete: npm workspaces, a strict TypeScript game-core package, the shared game interface, Classic Ludo rules for 2–4 players, unit/property-style tests, reproducible lockfile installs, ESLint purity restrictions and non-mutating Prettier verification are in place.
- Phase 3 is complete: Expo SDK 56 Android shell, package ID `com.umang.friendlyclash`, Manrope, Midnight & Gold, reusable components, four tabs, haptics, reduced motion, CI checks and the preview APK are delivered. Physical-device installation remains unverified.
- Phase 4 is complete (owner-confirmed Android verification, 2026-12-04): Supabase profiles/RLS migration and authenticated account-deletion Edge Function are deployed; the two-user RLS assertions passed in a rollback-only transaction. Native Google sign-in, secure session persistence, onboarding, profile editing/avatar upload, sign-out and account deletion passed the owner's device checks. Repository CI and the Android preview build passed.
- Phase 5 implementation is complete: exact username/friend-code lookup, requests, blocks, invites and private Realtime presence are integrated; the 23-assertion database authorization suite passed and the owner confirmed public Realtime access is disabled. Under the approved no-routine-APK workflow, two-account native presence verification is deferred to final Android QA and is not claimed as passed.
- Phase 6 is in implementation: the Colyseus room server and mobile Games screen are connected in the `phase-6/rooms-authoritative-ludo` branch; CI and live integration tests are in progress. Database authorization tests and physical two-account Realtime verification are tracked before closure.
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

**Status:** Complete. Android preview APK built successfully; repository checks pass. Physical-device installation remains unverified.

Acceptance criteria:
- Scaffold `apps/mobile` with Expo, React Native and TypeScript.
- Implement the approved Midnight & Gold tokens, selected typeface, spacing, accessible 48dp controls and reusable Button, Card, Avatar, Sheet, Chip, Toast and Tab bar components.
- Implement Home, Games, Friends and Profile tabs with placeholder content.
- Add haptic and motion presets, including reduced-motion support.
- Add a development-only style gallery.
- Produce an EAS preview APK and document exact installation steps. **Delivered:** [Friendly Clash 0.1.0 preview APK](https://expo.dev/artifacts/eas/gGjqHWqx4l-y1v5sVQvEkYQnfnQCswtphAv11yJ_k80.apk).

## Phase 4 — Accounts and profiles

Acceptance criteria:
- Add Supabase schema through checked-in migrations: profiles with unique username, display name, avatar and creation timestamp.
- Apply and test RLS using at least two test users.
- Implement the owner-approved sign-in method, onboarding, profile creation/editing, avatar selection and sign-out.
- Implement account deletion and the required user-facing deletion path.
- Keep secrets out of Git; provide `.env.example` and setup instructions.

## Phase 5 — Friends and presence

**Status (2026-12-04):** Implementation and database authorization testing are complete. The owner confirmed **Allow public access** is disabled in Supabase Realtime settings. Two-account native online/offline and friend-flow testing is deferred to final integrated Android QA under the approved no-routine-APK workflow; this verification is not represented as passed.

Acceptance criteria:
- Add friendships for pending requests, accepted relationships and blocks.
- Add by username or share code; accept, decline, remove and block.
- Add online presence through Supabase Realtime.
- Implement Friends UI, requests, search, presence and invite entry points.
- Test authorization and blocked-user behaviour.

## Phase 6 — Rooms and authoritative Ludo server

**Status (2026-12-04):** Implementation is present on `phase-6/rooms-authoritative-ludo`: Supabase-token verification, private Colyseus room creation/join, lobby rules, host-only options, ready state, authoritative game actions, per-player public game views, turn timers, 120-second reconnect grace, client state resync and mobile Games-tab room flow. Automated SDK integration and deterministic bot-soak tests are included. Final closure still requires CI verification, an owner-selected host, deployment, and live Android connectivity validation. No hosting service has been selected or provisioned.

Acceptance criteria:
- Create `apps/server` using Colyseus and TypeScript.
- Support room creation/join by code, lobby seats, ready states, host-only options, player limits, start, reconnect, turn timers and rejoin.
- Run Ludo through `packages/game-core`; server generates dice and owns all match state.
- Clients send intents only; validate every action server-side.
- Add tests for turn/rule enforcement, reconnects, hidden/private data boundaries and simulated-bot load/soak behaviour.
- Deploy only to a verified zero-cost host or after the owner explicitly approves a price; connect via the mobile development screen first. Do not provision paid services without approval.

## Phase 7 — Ludo on mobile

Acceptance criteria:
- Implement the Skia board, tokens, dice, tap-to-move and legal-move highlights.
- Add capture, home, win, sound and haptic feedback.
- Support lobby-to-match-to-result flow, spectators and rejoin.
- Respect reduced motion and accessibility settings.
- Measure performance and target 60 fps on a mid-range Android device; record the actual test device and results.

## Phase 8 — Chat, reactions and interactions

Acceptance criteria:
- Add in-room ephemeral chat unless the owner separately approves persistence.
- Add five quick reactions, full emoji tray, floating reactions and unread badges.
- Add long-press avatar menu: wave, nudge, cheer, taunt and emoji.
- Rate-limit interactions; support mute and block.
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
- Add crash/error reporting (Sentry or approved equivalent) and privacy review; no analytics unless separately approved.
- Profile performance, accessibility, offline and reconnect edge cases.
- Prepare store listing assets, privacy policy and data-deletion page.
- Produce Play Store internal-testing AAB and installation/testing instructions.
- Complete release checklist and record known limitations.

## Definition of done for every phase

- Tests pass locally and in CI; new logic has focused tests.
- State which Android emulator/device was used; do not claim device verification if none was available.
- No secrets in the repository; update `.env.example`.
- Update `docs/architecture.md` and this roadmap when architecture or phase status changes.
- Push the phase completion tag `phase-N-done`.
- Send one report of at most 12 lines and stop for explicit approval before starting the next phase.

## Delivery guardrails

- One approved phase at a time; no scope creep.
- Do not modify application code during Phase 0.
- Preserve the existing GitHub Pages deployment of `apps/web` until the owner explicitly approves otherwise.
- Never force-push, rewrite history or delete branches/tags.
- Never commit secrets or claim tests/device checks that were not actually run.
- Record out-of-scope ideas in `docs/backlog.md` rather than implementing them.
