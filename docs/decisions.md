# Project decisions

- Selected source reference: `G.html` (Midnight & Gold Ludo prototype).
- The older `C.html` prototype is not included in this repository.
- First implementation stage: modular browser prototype, not native Android yet.
- Preserve the selected visual direction while separating markup, styles, configuration, state, rules and audio.
- Existing gameplay rules and Duo layout still require validation; this extraction does not certify them as final.

## Approved product and architecture decisions

- Product vision: Android-first private social gaming app for invited friends; Ludo first, followed by UNO, Carrom and Hide & Seek.
- Product name used in the mission: **Friendly Clash** (final display-name confirmation is still requested below).
- Design direction: Midnight & Gold, with the tokens and interaction requirements in the approved mission.
- Target architecture: npm workspaces with Expo/React Native mobile app, Colyseus authoritative server, pure TypeScript shared game core, Supabase for identity/data, and LiveKit voice later.
- Existing `apps/web` remains a reference PWA and must continue deploying through GitHub Pages; it is not to be extended.
- Server is authoritative for all game state, dice/decks and hidden information. Clients submit intents only.
- Work is phase-gated: one phase at a time, and no next phase starts without explicit owner approval.
- Repository workflow per the mission: small direct commits to `main`, tests before every push, no force-push/history rewrite/deleting refs, and a `phase-N-done` tag after each completed phase.

## Phase 0 audit snapshot (2026-12-03)

- The repository is currently a plain browser prototype, not yet a workspace monorepo. The only app directory is `apps/web`; `apps/mobile`, `apps/server` and `packages/game-core` do not exist yet.
- Existing root test command is `npm test` -> `node --test`; current GitHub Actions also runs Playwright Chromium E2E.
- The latest main Prototype checks run at the time of audit passed both unit/integration tests and Chromium E2E. Local execution could not be performed in this environment because GitHub could not be reached from the shell (DNS/network resolution failure).
- The existing PWA deployment workflow is path-filtered to `apps/web/**` and its workflow file. The last successful deployment followed the latest actual app-web code change; later test-only commits did not trigger a new PWA deployment.
- The pure rules module and board configuration have no DOM access and are separated from rendering.
- Dice RNG is injectable through the controller dependency.
- Reset increments a generation counter, clears tracked timers and guards delayed callbacks; regression tests cover reset during dice, entry, waypoint and capture-return animation.
- Logical token progress is still coupled to animation completion callbacks; this remains unfinished for Phase 1.
- Showcase scenarios mutate selected tokens but do not establish a fully isolated baseline for every run; this remains unfinished for Phase 1.
- `game-controller.js` has inconsistent indentation/formatting; this remains unfinished for Phase 1.
- A real controller-level test exists for exact non-six home arrival and verifies the turn advances; this item is complete.
- Existing Classic/Duo rules and board geometry are documented as provisional and still require gameplay validation. Duo is not approved as a production two-player mode.

## Phase 2 implementation decisions (2026-12-03)

- `apps/*` and `packages/*` are npm workspaces. `apps/web` is included only through a private workspace manifest; its prototype runtime files have not been rewritten or extended.
- `packages/game-core` is pure TypeScript and uses the shared `GameModule` interface with typed state transitions/events and an injected random source.
- The exported `ludoGame` module implements the current Classic rules for 2–4 players. Six-to-enter, exact finish, safe-square protection, multiple-token capture, three-six forfeiture and six/capture extra turns are represented in the core.
- The core does not export a separate Duo ruleset. The existing Duo UI remains an unvalidated preview; its rules/team interpretation must be approved before production implementation.
- Generated legal-play tests exercise state/token/stat invariants over multiple deterministic seeds. Terminal states expose no further legal actions.
- The owner explicitly requested Phase 2 work before closing the three Phase 1 items above. Phase 2 implementation does not mark Phase 1 complete; those items remain open.

### Phase 2 verification (2026-12-03)

- The shared Ludo core supports 2–4 players and is implemented as a pure TypeScript module behind the approved `GameModule` contract.
- The game-core suite has 13 focused test cases. Its deterministic property-style runs check 40 two-player games, 10 three-player games and 10 four-player games for termination, legal-state invariants and immutable transitions.
- The strict TypeScript build has no DOM or Node ambient types. ESLint rejects DOM globals, timers, Node built-ins and ambient `Math.random` in the game-core source.
- `npm run check` verifies Prettier formatting without rewriting files, then runs ESLint, strict TypeScript, the game-core tests and existing browser-prototype tests. Chromium E2E remains in CI.
- A root npm lockfile v3 is committed; Prototype checks and GitHub Pages use `npm ci`.
- GitHub Pages deployment run #40 passed. No existing `apps/web` gameplay source was modified.
- The `phase-2-done` annotated tag is created by the closing Prototype checks workflow only after all checks pass on the final main push.
- The complete repository suite was not run locally in this session; GitHub Actions is the full-suite verification.

## Owner decision required to deploy and close Phase 6

- The Colyseus server hosting provider is not selected or provisioned. Keep the first implementation within a zero-cost or owner-approved spending limit. Do not provision a paid server without explicit approval.
- Google-only sign-in, Friendly Clash app display name and Android package ID `com.umang.friendlyclash` were confirmed during Phase 3/4.
- Phase 5 uses Supabase Auth/Postgres for private friendships and Supabase Realtime Presence for friends-only online status. Presence channels are private and use topic-level RLS.

## Phase 5 implementation decisions (2026-12-04)

- Friend discovery is exact-match only by username or generated 16-character friend code. Friend codes are immutable after profile creation.
- Friendship state is stored once per canonical user pair, with the requester stored separately; blocked relationships are stored directionally and suppress discovery in both directions.
- Client writes to relationship tables are denied. All supported friend actions go through authenticated SECURITY INVOKER RPC wrappers, which call search/action helpers in the non-exposed `private` schema.
- Current profile rows stay private. Friend search returns only the minimal display fields needed by the Friends screen.
- Presence uses private `fc-presence:<user UUID>` channels. Users can publish only to their own topic; only the user and accepted friends can read it. Supabase Realtime's **Allow public access** setting must be disabled in the Dashboard for private-channel authorization to be enforced.

## Phase 1 close-out (2026-12-03)

The remaining Phase 1 stabilization gaps are closed:

- **Animation-independent logic:** legal moves synchronously commit token progress, captures, capture statistics and turn outcome. Animation callbacks interpolate render coordinates and release the visual input lock only; they do not decide the result.
- **Showcase isolation and cleanup:** each supported demo begins with a clean state baseline for the selected mode, clears effects and stale dice/turn/modal/demo callbacks, and then applies only its scenario setup. Regression tests exercise consecutive demos and timer cancellation.
- **Controller formatting:** apps/web/ludo/scripts/controller/game-controller.js now uses consistent two-space indentation.

The earlier completed Phase 1 items remain in place: pure rules separated from DOM, injected dice randomness, reset invalidation for stale callbacks and the exact non-six home-arrival controller regression.


## Phase 5 verification workflow adjustment (2026-12-04)

- The owner confirmed that Supabase Realtime **Allow public access** is disabled for the Friendly Clash project.
- The 23-assertion friendship/block/presence authorization test suite passed in a rollback-only transaction.
- The owner approved minimizing EAS APK builds: implementation and browser/automated checks should be used continuously; installable APKs are reserved for major native verification and the final release.
- The two-account native presence/friend-request test is deferred to final integrated Android QA. This is a documented unverified item, not a passed test.

## Phase 6 implementation decisions (2026-12-04)

- The authoritative server is a Node.js 22+ TypeScript workspace using Colyseus 0.18. Server dice and game randomness use Node's cryptographic random source.
- A private Colyseus room uses its assigned room ID as the invite code, avoiding a second, non-atomic room-code registry.
- Supabase Auth verifies each access token. The server reads the player's own profile through the JWT-scoped Data API client; it does not require a service-role key.
- The server accepts only action intents and binds every action to the authenticated room participant. It owns the game-core state and emits a player-scoped public view.
- The client uses the Colyseus SDK and stores its reconnection token in SecureStore for rejoin within the room's 120-second grace period. It requests a fresh lobby/game snapshot after listener registration and after reconnection to close the `onJoin` event timing race.
- The room factory accepts an injectable `RandomSource` for deterministic tests while defaulting to the server's cryptographically secure RNG in production.
- Automated coverage includes real local Colyseus SDK clients with two injected test identities, host/ready/start and turn-authority checks, player-scoped legal-move views, plus deterministic four-bot match simulations. These do not certify live Supabase credentials or native Android networking.
- Hosting remains unselected. Local development and CI implementation proceed without provisioning paid resources; deployment needs owner selection and explicit approval for any nonzero cost.
