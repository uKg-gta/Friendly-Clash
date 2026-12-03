# Friendly Clash architecture

## Repository workspaces

The repository uses npm workspaces (`apps/*` and `packages/*`):

- `apps/web` is the existing browser PWA/Ludo prototype. It remains a reference and keeps its independent static deployment through GitHub Pages. Its gameplay files were not ported to or rewritten for this phase.
- `packages/game-core` contains platform-independent TypeScript game contracts and rules. It has no DOM, canvas, timers, network APIs, UI dependencies or ambient randomness.
- `apps/mobile` and `apps/server` are intentionally deferred. The approved future mobile client is Expo/React Native; the future multiplayer server is Node/TypeScript with Colyseus.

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

ESLint rejects DOM globals, browser storage, timers, Node built-in imports and `Math.random` in `packages/game-core/src`. Rules therefore receive randomness only through `RandomSource`. Prettier has separate `format` and non-mutating `format:check` scripts; `npm run check` uses the check-only command.

## Tests and invariants

The game-core suite covers legal moves, exact home arrival, safe-square protection, multiple-token captures, extra turns, three-six forfeits, victory and public-view boundaries. Generated legal-play tests exercise 40 deterministic two-player games plus 10 three-player and 10 four-player games. Every transition must return a new state without mutating its input; every token remains in the `-1..56` range; each player retains four token slots; statistics remain valid; and each generated match must terminate within the tested bound with no legal actions after victory.

The workspace test command also runs the existing browser-prototype Node tests. GitHub Actions runs the Chromium end-to-end suite as a separate check.

## Authority and future integration

The game core is deterministic apart from the injected random source. When `apps/server` is introduced, the server must supply the authoritative RNG, own the state and validate every submitted player intent. Clients must not generate authoritative dice results or write match results. The game core itself does not establish networking, persistence, identity or trust boundaries; those are responsibilities of the future server and data layers.

## Phase sequencing note

Phase 1 stabilization is complete. The controller commits legal token positions, captures and turn outcome before visual animation completion; animation callbacks only interpolate presentation and release the input lock. Each showcase starts from a clean mode-specific baseline and clears pending demo work/effects. Focused tests cover immediate state updates, reset safety, exact non-six arrival and showcase isolation.
