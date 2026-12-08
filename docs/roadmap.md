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

## Completion record (owner attestation 2026-12-08)

The owner attests that **Phases 1–7B are complete and verified** as of 2026-12-08. This is an owner attestation; no Android device models, test measurements or performance measurements are recorded here.

| Phase | Recorded status |
|---|---|
| 1–4 | Complete; previously recorded as complete in the phase history below. |
| 5 | Complete — owner-attested 2026-12-08. |
| 6 | Complete — owner-attested 2026-12-08. |
| 7 | Complete — owner-attested 2026-12-08. |
| 7B | Complete — owner-attested 2026-12-08. |
| 8 | Merged in PR #30; production migration applied and Worker deployed. The owner waived physical-device QA on 2026-12-08. The unverified device-level checks are listed under Phase 8. |
| 9 | Merged in PR #33 and deployed (production migration, Supabase Edge Function and Cloudflare Worker). Real-match end-to-end result delivery and Android device QA remain open. |

The completion status for Phases 5, 6, 7 and 7B supersedes the earlier pending/open wording retained under each phase's **History (superseded)** entry. No device model or measurement is implied by the owner attestation.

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

**Status:** Complete — owner-attested 2026-12-08.

**History (superseded):** On 2026-12-04, implementation and database authorization testing were complete. The owner confirmed **Allow public access** was disabled in Supabase Realtime settings. The earlier record deferred two-account native online/offline and friend-flow testing to final integrated Android QA; the 2026-12-08 owner attestation supersedes that open status.

Acceptance criteria:
- Add friendships for pending requests, accepted relationships and blocks.
- Add by username or share code; accept, decline, remove and block.
- Add online presence through Supabase Realtime.
- Implement Friends UI, requests, search, presence and invite entry points.
- Test authorization and blocked-user behaviour.

## Phase 6 — Rooms and authoritative Ludo server

**Status:** Complete — owner-attested 2026-12-08.

**History (superseded):** On 2026-12-06, the Cloudflare Worker was deployed at `https://friendly-clash-room-server.umangghiria90.workers.dev`; its `LudoRoom` class was exported as a SQLite-backed Durable Object and its two required Supabase secret bindings were configured. Main-branch production smoke checks passed for `/health` and unauthenticated room creation (401). Mobile app configuration defaulted to the deployed Worker. On `main` commit `0a3910e898431d0ebae08ffecc9cac19c73dd2e6`, Cloudflare checks passed (13 tests, including malformed internal identities, UTF-8 oversized payloads, rate limiting, actual socket reconnect and object eviction/rehydration) and Prototype checks passed, including repository checks and Chromium E2E. The historical record said the latest UTF-8 byte-count guard had not yet been promoted and left Android match/reconnect verification open. The 2026-12-08 owner attestation supersedes the phase status; it does not add device models or measurements to this roadmap.

Architecture and acceptance criteria:
- Preserve the original Colyseus implementation in `apps/server` until Cloudflare replacement passes integrated verification.
- Use a Cloudflare Worker and one SQLite-backed Durable Object per private invite room.
- Verify Supabase identity and read the player's profile under the player's own JWT; never use the service-role key in the Worker.
- Support room creation/join by code, lobby seats, ready states, host-only options, player limits, start, reconnect, turn timers and rejoin.
- Run Ludo through `packages/game-core`; keep platform-independent room transitions in `packages/room-core` and shared client/server wire contracts plus untrusted-input parsing in `packages/protocol`. The Worker owns clocks, randomness, sockets, alarms and persistence; mobile sends typed intents only.
- Clients send intents only; validate every action server-side.
- Test room rules and lifecycle transitions in `packages/room-core`: host permissions/departure, four-player capacity, reconnect grace periods, turn actions, injected timeout handling and alarm scheduling. Test the protocol parser against malformed payloads and the Worker boundary against four-seat rooms and invalid WebSocket intents.
- **History (superseded):** The 2026-12-06 status listed Durable Object hibernation/restore and storage recovery, rate-limit enforcement, malformed identity and oversized-message tests, actual-socket reconnect edge cases, and live two-account Android verification as open gates. The 2026-12-08 owner attestation supersedes that open Phase 6 status.
- Require green PR CI for formatting, lint, typecheck, build, unit/integration tests and Chromium E2E. No local execution is claimed where no local runtime was used.
- Deploy only after the Worker passes verification and the owner has a live Android build. Do not provision paid services or exceed Cloudflare free allowances without explicit approval.
- Confirm rollback to Colyseus before removing it.

## Phase 7 — Ludo on mobile

**Status:** Complete — owner-attested 2026-12-08.

**History (superseded):** On 2026-12-06, the native Skia board, server-driven token rendering, legal-move selection, dice feedback, audio/haptics, reduced-motion handling, match results and authenticated read-only spectator flow were implemented in the mobile/Cloudflare source. Focused board-layout, room-core and Durable Object spectator tests had been added. The prior status kept Phase 7 open pending CI, an updated Android build and named-device verification. The 2026-12-08 owner attestation supersedes that status; this roadmap does not record device models or measurements.

Acceptance criteria:
- Implement the Skia board, tokens, dice, tap-to-move and legal-move highlights.
- Add capture, home, win, sound and haptic feedback.
- Support lobby-to-match-to-result flow, spectators and rejoin.
- Respect reduced motion and accessibility settings.
- Measure performance and record the actual Android device and results.

## Phase 7B — Ludo experience redesign

**Status:** Complete — owner-attested 2026-12-08.

**History (superseded):** Previously recorded as planned and owner-approved as the next product-design milestone, with design direction and detailed screens to be agreed before implementation. That planned status is superseded by the 2026-12-08 owner attestation.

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

**Status:** Merged in PR #30. The production migration is applied and the Cloudflare Worker is deployed. The owner waived physical-device QA on 2026-12-08.

**Unverified after the owner waiver:** Live two-device chat delivery and reconnect/history replay; spectator read-only chat and reaction permissions; all reaction and targeted-interaction delivery/cooldown behavior; mute/block delivery rules across active sessions; lifecycle cleanup/rehydration behavior on actual devices; and Android accessibility, layout and gameplay regression. This list records what has not been established by physical-device QA; it does not reverse the owner's waiver.

Acceptance criteria:
- Add in-room ephemeral chat unless the owner separately approves persistence.
- Add quick reactions, emoji tray, floating reactions and unread badges.
- Add avatar interactions and rate limiting; support mute and block.
- Test permissions, rate limits and blocked/muted behaviour.

## Phase 9 — Results, stats and history

**Status:** Merged in PR #33 and deployed. The production Supabase migration is applied, `record-match-result` is deployed, and the Cloudflare Worker is deployed with its HMAC secret binding. Real-match end-to-end result delivery and Android device QA remain open. See `docs/qa/phase-9.md` and `docs/qa/phase-9-smoke.md` for the remaining verification.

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
- Produce and distribute an installable Android APK and provide installation/testing instructions. APK distribution, not a Play Store AAB, is the release artifact for this roadmap.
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
