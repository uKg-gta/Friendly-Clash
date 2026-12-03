# Friendly Clash

Friendly Clash is an Android-first private social gaming project for invited friends. The repository is now an npm-workspaces monorepo. The existing browser PWA remains a reference prototype; the shared TypeScript game core is the first production-oriented package.

## Workspaces

- `apps/web` — the existing browser PWA and Ludo prototype. It remains a reference app and continues to deploy through GitHub Pages.
- `packages/game-core` — pure TypeScript game contracts and Classic Ludo rules. This package is shared by future mobile and authoritative server work.
- `apps/mobile` and `apps/server` — intentionally not scaffolded in this phase; they belong to later approved phases.

## Setup and checks

Use Node.js 20 or newer and npm. The check command verifies Prettier formatting, then runs ESLint, strict TypeScript type-checking, the game-core unit/property-style tests, and the existing browser-prototype tests:

```bash
npm ci
npm run check
npm run build
```

`npm run check` verifies formatting without modifying files, then runs ESLint, strict TypeScript type-checking, the game-core unit/property-style tests, and the existing browser-prototype tests. Use `npm run format` to apply Prettier formatting. GitHub Actions also runs the existing Playwright Chromium end-to-end suite.

To view the existing PWA locally, start a static server from the repository root:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/apps/web/ludo/`.

## Shared game core

Every game module follows the common `GameModule` contract in `packages/game-core/src/types.ts`:

- `id`, `minPlayers`, and `maxPlayers`
- `createInitialState(options)`
- `getLegalActions(state, playerId)`
- `applyAction(state, action, rng) -> { state, events }`
- `getPublicView(state, playerId)`
- `isFinished(state)` and `getResult(state)`

Randomness is supplied through the `rng` argument. The rules package does not use ambient randomness, timers, DOM APIs, canvas, network access or UI code. State transitions return a new state and typed events.

Classic Ludo supports 2–4 players, four tokens per player, six-to-enter, exact home arrival, safe-square protection, captures, the three-consecutive-sixes forfeiture rule, six/capture extra turns and a terminal winner result. The existing Duo screen remains a provisional visual preview; it is not certified or exported as a separate production game mode.

## Environment configuration

Phase 2 has no runtime environment variables; `.env.example` intentionally contains comments only. Future phases must add only approved variable names and must never commit credentials.

## Current boundaries

There is not yet an Expo mobile app, Colyseus server, authentication, friend service, online multiplayer or persistent match history. Those belong to later phases. Until the authoritative server exists, the browser prototype is local-only and must not be described as server-authoritative.
