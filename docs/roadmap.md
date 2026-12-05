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
- Phase 6 Cloudflare migration implementation is now on `main` (commit `55b6acd618b5283f55d56c8deac8e93a079c24bc`). The original Colyseus implementation remains intact in `apps/server` as rollback/reference. The additive Worker uses SQLite-backed Durable Objects, Supabase JWT/profile verification, hibernatable WebSockets, server-authoritative Ludo state, alarms, reconnection records and a mobile transport adapter. GitHub Actions run 269 passed the full scripted check and Chromium E2E suite on the PR head; push run 268 also passed on the same commit. Local commands were not run in this environment.
- Phase 6 is **not closed**. Required lifecycle tests (reconnect expiry/recovery, host departure, alarm persistence/execution, Durable Object hibernation/restore, rate limits, malformed input and four-player capacity), local validation and live two-account Android verification remain open. No Worker has been deployed and no Cloudflare resource or paid plan has been provisioned.
- CI restoration was merged through PR #16 after Prototype and Cloudflare Durable Objects checks passed on the same PR head. The temporary lockfile repair workflow was removed through PR #17; both required checks passed on that cleanup PR. Checkpoint 1B adds the free-plan ADR/capacity model, a platform-independent room-core package, and a versioned protocol package; its PR checks remain the acceptance gate.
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

**Status (2026-12-05):** Cloudflare migration code is on `main`, commit `55b6acd618b5283f55d56c8deac8e93a079c24bc`. CI PR run 269 and push run 268 passed on the same source commit. Local verification, live deployment and live Android verification remain incomplete. Do not call Phase 6 complete yet.

Architecture and acceptance criteria:
- Preserve the original Colyseus implementation in `apps/server` until Cloudflare replacement passes integrated verification.
- Use a Cloudflare Worker and one SQLite-backed Durable Object per private invite room.
- Verify Supabase identity and read the player's profile under the player's own JWT; never use the service-role key in the Worker.
- Support room creation/join by code, lobby seats, ready states, host-only options, player limits, start, reconnect, turn timers and rejoin.
- Run Ludo through `packages/game-core`; server generates dice and owns all match state.
- Clients send intents only; validate every action server-side.
- Add tests for turn/rule enforcement, reconnects and expiry, hidden/private data boundaries, host departure, four-player capacity, Durable Object storage restoration, WebSocket hibernation and alarm recovery.
- Test abuse boundaries including rate limiting, message size and malformed messages/identity.
- Run local `npm ci`, lint, typecheck, build and all tests; distinguish local from CI results.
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
