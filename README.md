# Friendly Clash

Friendly Clash is an Android-first private social gaming project for invited friends. The repository is an npm-workspaces monorepo.

## Workspaces

- `apps/mobile` — Expo/React Native Android-first app with Google sign-in, profiles, friends and presence.
- `apps/web` — existing browser PWA and Ludo prototype, retained as a reference and deployed through GitHub Pages.
- `packages/game-core` — pure TypeScript game contracts and Classic Ludo rules shared by future mobile/server work.
- `apps/server` — Node.js/TypeScript Colyseus server for private, authoritative Ludo rooms.

## Setup and checks

Use Node.js 22+ and npm:

```bash
npm ci
npm run check
npm run build
```

`npm run check` verifies formatting, lint, strict type checks, workspace tests and an Android Metro export of the mobile app. GitHub Actions also runs the existing Playwright Chromium end-to-end suite.

To view the existing PWA locally, start a static server from the repository root:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/apps/web/ludo/`.

## Shared game core

Every game module follows the common `GameModule` contract in `packages/game-core/src/types.ts`. Randomness is injected; rules do not use ambient randomness, timers, DOM APIs or UI code. Classic Ludo supports 2–4 players, four tokens each, six-to-enter, exact home arrival, safe squares, captures, extra turns and terminal victory.

## Current boundaries

The mobile app includes Google authentication, player profiles, friend requests, blocks, online presence and the Phase 6 private-room development flow. `apps/server` owns Ludo room membership, lobby state, dice, turns and legal actions; clients submit intents only. The interactive Skia board, match history and additional games remain later phases. The browser prototype remains local-only and is not server-authoritative.
