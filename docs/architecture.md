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

## Authority and future integration

The game core is deterministic apart from the injected random source. When `apps/server` is introduced, the server must supply the authoritative RNG, own the state and validate every submitted player intent. Clients must not generate authoritative dice results or write match results. The game core itself does not establish networking, persistence, identity or trust boundaries; those are responsibilities of the future server and data layers.

## Phase sequencing note

At the owner's direction, Phase 2 groundwork was started while three Phase 1 stabilization items remained open in the audit: animation-independent logical token state, clean showcase isolation and consistent controller formatting. This does not mark Phase 1 complete. Those items remain visible in `docs/roadmap.md` and must be resolved before dependent production-client work unless the owner changes the sequence.
