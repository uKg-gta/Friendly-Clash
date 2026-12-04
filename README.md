# Friendly Clash

Friendly Clash is an Android-first private social gaming project for invited friends. The repository is an npm-workspaces monorepo.

## Workspaces

- `apps/mobile` — Expo/React Native Android-first app with Google sign-in, profiles, friends, presence and private game rooms.
- `apps/web` — existing browser PWA and Ludo prototype, retained as a reference and deployed through GitHub Pages.
- `packages/game-core` — pure TypeScript game contracts and Classic Ludo rules shared by mobile and server.
- `apps/cloudflare` — Cloudflare Worker and SQLite-backed Durable Objects for authoritative private Ludo rooms.
- `apps/server` — original Node.js/TypeScript Colyseus room server retained unchanged as the Phase 6 rollback/reference implementation while the Cloudflare migration is verified.

## Setup and checks

Use Node.js 22+ and npm:

```bash
npm ci
npm run check
npm run build
```

`npm run check` verifies formatting, lint, strict type checks, workspace tests and an Android Metro export of the mobile app. GitHub Actions also runs the existing Playwright Chromium end-to-end suite and the Cloudflare Workers test runtime.

## Cloudflare room server

Configure the two Worker secrets described in [apps/cloudflare/README.md](apps/cloudflare/README.md), then set `EXPO_PUBLIC_GAME_SERVER_URL` in the mobile build environment to the Worker URL. The mobile client uses an authenticated WebSocket connection to a Durable Object per room. Room state and timers are stored in SQLite-backed Durable Object storage; the original Colyseus server is retained until live Android testing and rollback checks are complete.

## Existing PWA

To view the existing PWA locally, start a static server from the repository root:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/apps/web/ludo/`.

## Shared game core

Every game module follows the common `GameModule` contract in `packages/game-core/src/types.ts`. Randomness is injected; rules do not use ambient randomness, timers, DOM APIs or UI code. Classic Ludo supports 2–4 players, four tokens each, six-to-enter, exact home arrival, safe squares, captures, extra turns and terminal victory.

## Current boundaries

Supabase remains responsible for authentication, profiles, friendships and presence. The Cloudflare Worker verifies the Supabase access token and reads only the authenticated player's profile through the same JWT and existing RLS. The Worker owns room membership, lobby state, dice, turns and legal actions; clients submit intents only. The interactive Skia board, match history and additional games remain later phases. The browser prototype remains untouched.
