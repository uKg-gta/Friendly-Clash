# Friendly Clash Durable Objects backend

This is the Cloudflare **Worker + Durable Objects** implementation for Friendly Clash. It is developed alongside `apps/server` (Colyseus) so the existing server remains available as a rollback until the Cloudflare version passes device testing.

## Architecture

- The Worker verifies Supabase access tokens using Supabase Auth, then reads the caller's own profile using the same JWT (so profile row-level security remains in force).
- Each private Ludo room is routed to a deterministic Durable Object name derived from its eight-character room code.
- The Durable Object owns lobby membership, host permissions, readiness, game phase, authoritative Ludo actions, and turn timers.
- Room state is stored in Durable Object SQLite. WebSockets use the Hibernation API and per-socket serialized attachments so a room can be evicted and restored without dropping connected players.
- Supabase tokens are sent as a base64url WebSocket subprotocol only for the handshake; they are not written into Durable Object storage.

## Develop and test

Use Node.js 22+.

```bash
npm install
npm run cf-typegen
npm test
npm run dev
```

The local Worker listens on `http://localhost:8787`. Check `GET /health`.

## Deploy

Authenticate Wrangler with the Cloudflare account that owns this project, then run:

```bash
npx wrangler deploy
```

The script name is `friendly-clash-durable-server`; do not deploy over the existing `umang` Worker.

After deployment, verify `https://friendly-clash-durable-server.<your-workers.dev-subdomain>.workers.dev/health`. Add that base URL to `EXPO_PUBLIC_DURABLE_GAME_SERVER_URL` when testing the mobile app.

## Safety and rollback

Do not remove or rename the Colyseus server, change the game-core rules, or switch the production mobile config until authenticated create/join, host-only options, ready/start, legal roll/move, reconnect, disconnect grace, and two-physical-device behavior are verified. Clear `EXPO_PUBLIC_DURABLE_GAME_SERVER_URL` to return to the existing Colyseus backend.
