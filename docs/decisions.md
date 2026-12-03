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

- Final verified implementation/workflow commit: `711b18c3dbd481ccac32e394aa3d2d9888477f40`.
- Prototype checks run #97 passed `npm ci`, Prettier formatting, ESLint 10, strict TypeScript type-check, game-core unit/property tests, existing Node test suite and Playwright Chromium E2E.
- Pages deployment run #40 completed successfully after switching the Pages workflow to the committed lockfile and `npm ci`; no existing `apps/web` runtime source was changed.
- A root npm lockfile v3 is committed, and both workflows now use deterministic `npm ci` installs.
- ESLint is on the supported v10 line, with `@eslint/js` 10.0.1 and `typescript-eslint` 8.74.0.
- The required `phase-2-done` Git tag remains pending because the GitHub actions exposed in this session provide branch-ref updates but no tag creation action. The code and CI acceptance checks are complete; formal tag closure is not claimed.

## Owner decisions required before Phase 3/4/6

1. **Colyseus hosting:** choose one of these low-cost starting options (prices are current published USD list prices; usage, tax and currency conversion can change the bill):
   - **Railway Hobby:** $5/month minimum, including $5 of monthly resource usage; extra usage is billed above that credit. Good low-friction first deployment. Source: https://railway.com/pricing
   - **Render Starter web service:** $7/month for 0.5 CPU / 512 MB RAM. More predictable baseline cost, but modest resources; free tier has limitations and is not recommended for a persistent production game server. Source: https://render.com/pricing
   - My initial preference is Railway Hobby for early development, with a spending alert/usage cap discipline and a later load test before production commitment.
2. **Sign-in:** confirm Google-only, or Google plus phone OTP. Phone OTP introduces SMS provider costs in India; the app should not add phone OTP unless explicitly approved. Google-only is my simpler default recommendation.
3. **App display name:** confirm **Friendly Clash** as the final Play Store/app display name.
4. **Android application ID/package ID:** confirm a reverse-DNS ID. Suggested: `com.umang.friendlyclash`; it is only a proposal and has not been configured or reserved.
