# Friendly Clash game server

The authoritative multiplayer service uses Node.js 22+, TypeScript and Colyseus 0.18. The browser PWA remains a separate local-only prototype and is not used as the multiplayer server.

## Local development

Requirements: Node.js 22+ and npm. Set server-only values in the repository-root `.env`:

```bash
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
GAME_SERVER_PORT=2567
GAME_SERVER_HOST=0.0.0.0
```

Then run:

```bash
npm ci
npm run dev --workspace @friendly-clash/server
```

Run the server tests, including two simulated authenticated clients and four-bot match soak coverage:

```bash
npm run test --workspace @friendly-clash/server
```

The server listens on port 2567 by default. `GET /health` returns a basic health status. No service-role credential is required.

## Rooms and game authority

- A player creates a private `ludo` room; the unique Colyseus room ID is the invite code. Friends join by that ID.
- Classic Ludo supports 2–4 seats. The host chooses the seat limit and turn timer (off, 30, 45, 60 or 90 seconds).
- The host starts only after at least two connected players are ready.
- The server owns the random source, dice rolls, Ludo state, legal-action validation and timeout autoplay. Clients send only `roll` or `move_token` intents; client-supplied player IDs and dice results are never trusted.
- Every client receives its own `LudoPublicView`; legal token choices are included only for the active player.
- Unexpected disconnects retain the seat for up to 120 seconds. The mobile app stores the opaque reconnection token in SecureStore and attempts to resume the room after an app restart.
- Duplicate live sessions for the same account are rejected. Disconnected players can reclaim their original seat while the reconnection grace period is open.

## Messages

Client to server:
- `ready`: `{ ready: boolean }`
- `set_options`: `{ maxPlayers: 2 | 3 | 4, turnTimerSeconds: 0 | 30 | 45 | 60 | 90 }` (host only)
- `start`: no payload (host only)
- `game_action`: `{ type: 'roll' }` or `{ type: 'move_token', tokenIndex: 0 | 1 | 2 | 3 }`

Server to client:
- `lobby_state`, `game_started`, `game_state`, `game_events`, `turn_timer`, `turn_timed_out`, and `room_error`

The mobile development screen uses `EXPO_PUBLIC_GAME_SERVER_URL`. Use `http://10.0.2.2:2567` for the Android emulator, or your computer's LAN IP for a phone on the same Wi-Fi network.

## Deployment and scaling

No hosting provider is configured or provisioned. The automated room integration tests use an injected test authenticator and do not replace a live two-account Supabase/Android test. Deploy only after selecting a host; do not provision paid compute without explicit owner approval. This initial server is single-process; horizontal scaling requires shared Colyseus presence/driver configuration before using multiple instances.
