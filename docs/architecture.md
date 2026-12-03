# Friendly Clash architecture

## Repository workspaces

The repository uses npm workspaces (`apps/*` and `packages/*`):

- `apps/mobile` is the Android-first Expo/React Native client shell. It uses Expo SDK 56, Expo Router, TypeScript and the Midnight & Gold design system. The shell is present; accounts, social services and gameplay remain future phases.
- `apps/web` is the existing browser PWA/Ludo prototype. It remains a reference and keeps its independent static deployment through GitHub Pages. Its gameplay files were not ported or rewritten for the mobile shell.
- `packages/game-core` contains platform-independent TypeScript game contracts and rules. It has no DOM, canvas, timers, network APIs, UI dependencies or ambient randomness.
- `apps/server` is deferred. The approved future multiplayer server is Node/TypeScript with Colyseus.

## Mobile shell

The mobile app uses Expo SDK 56, React Native 0.85, Expo Router and Manrope. The Android package ID is `com.umang.friendlyclash`. Midnight & Gold tokens are centralized in `apps/mobile/src/theme/tokens.ts`; reusable UI includes Button, Card, Avatar, Sheet, Chip, Toast and TabBar. The four primary routes are Home, Games, Friends and Profile. Games/Friends/Profile are placeholders only.

Haptic helpers are best-effort and never block interactions. Motion durations and a reduced-motion accessibility hook are centralized; animated UI and modal transitions respect the system reduced-motion preference. A development-only style gallery is not linked from the production tab bar. The EAS preview profile is configured for an installable Android APK. The project is linked to Expo owner `friendly-clash` with project ID `8a91bf0e-791c-40e6-acf5-cc72feb29a66`. Android preview build `6f8615c5-a391-4633-977f-65b8082790c1` completed successfully (version `0.1.0`, build 1) from commit `d70392a`. APK: https://expo.dev/artifacts/eas/gGjqHWqx4l-y1v5sVQvEkYQnfnQCswtphAv11yJ_k80.apk. Install on Android by opening the link, downloading the APK, and allowing installation from the browser when prompted. Physical-device installation has not yet been verified.

## Shared game contract

`packages/game-core/src/types.ts` defines `GameModule<Options, State, Action, PublicView, Result, Event>`. Each module declares its ID and player limits and implements initial state creation, legal-action lookup, action application with an injected random source, a player-scoped public view, terminal-state detection and result production.

Rules consume intents and return `{ state, events }`. They do not perform side effects. Random values are supplied to `applyAction` as a `RandomSource` returning a number in `[0, 1)`. Invalid random output is rejected. State transitions produce new state and token/statistics arrays rather than mutating the supplied state.

## Classic Ludo core

`packages/game-core/src/ludo/board.ts` owns the logical 52-square loop, player start offsets and safe-square indices. `ludo.ts` implements the rules and typed events:

- 2–4 unique players, each with a distinct board color and exactly four tokens.
- Tokens move from yard (`-1`) to entry (`0`) only on a six and finish at step `56` only on an exact roll.
- The three-consecutive-sixes rule forfeits the turn before a token can move.
- A roll of six or a capture grants an extra turn. A non-six without a legal move advances the turn; a six without a legal move preserves the turn.
- Tokens on safe squares are not captured; all opposing tokens occupying a capturable destination are returned to the yard.
- A player wins when all four of their tokens reach step `56`. Finished states expose no further legal actions.
- Public views expose board positions and statistics to all players, but expose current legal token choices only to the active player.

Classic Ludo is the only Ludo module registered in the shared core. The existing browser Duo preview remains provisional until its gameplay/team rules are validated; this phase does not silently treat that preview as approved production behavior.

## Purity and type-safety enforcement

The root TypeScript configuration is strict and exposes only the ES2022 library to the game-core TypeScript build; DOM and Node ambient types are unavailable. It also enables unused-local/parameter checks, explicit return-path checks and no-emit-on-error.

ESLint rejects DOM globals, browser storage, timers, Node built-in imports and `Math.random` in `packages/game-core/src`. Rules therefore receive randomness only through `RandomSource`. Prettier has separate `format` and non-mutating `format:check` scripts; `npm run check` uses the check-only command after CI formatting.

## Tests and invariants

The game-core suite covers legal moves, exact home arrival, safe-square protection, multiple-token captures, extra turns, three-six forfeits, victory and public-view boundaries. Generated legal-play tests exercise deterministic two-, three- and four-player games. The workspace test command also runs existing browser-prototype Node tests and mobile design-token/navigation tests. GitHub Actions runs the Android Metro export and Chromium end-to-end suite.

## Authority and future integration

The game core is deterministic apart from the injected random source. When `apps/server` is introduced, the server must supply the authoritative RNG, own the state and validate every submitted player intent. Clients must not generate authoritative dice results or write match results. The game core itself does not establish networking, persistence, identity or trust boundaries; those are responsibilities of the future server and data layers.

## Phase sequencing note

Phase 1 stabilization is complete. The controller commits legal token positions, captures and turn outcome before visual animation completion; animation callbacks only interpolate presentation and release the input lock. Each showcase starts from a clean mode-specific baseline and clears pending demo work/effects. Focused tests cover immediate state updates, reset safety, exact non-six home arrival and showcase isolation.
