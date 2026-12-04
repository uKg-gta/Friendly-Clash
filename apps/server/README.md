# Friendly Clash game server

The authoritative multiplayer service uses Node.js, TypeScript and Colyseus. The browser PWA remains a separate local-only prototype and is not used as the multiplayer server.

## Local development

Requirements: Node.js 22 and npm.

```bash
npm ci
npm run dev --workspace @friendly-clash/server
```

The server listens on port 2567 by default. `GET /health` returns a basic health status. Set the following server-only environment variables before starting it:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `PORT` (optional; defaults to 2567)
- `GAME_SERVER_HOST` (optional; defaults to 0.0.0.0)

The server verifies room-join access tokens with Supabase Auth, then reads the caller's own profile using that caller's JWT and normal profile RLS. It does not use a service-role key.

## Rooms and game authority

- A player creates a private `ludo` room; its eight-character room ID is the invite code. Friends join by ID.
- Classic Ludo supports 2–4 seats. The host chooses the seat limit and turn timer (off, 30, 45, 60 or 90 seconds).
- The host starts only after at least two connected players are ready.
- The server owns the random source, dice rolls, Ludo state, legal-action validation and timeout autoplay. Clients send only `roll` or `move_token` intents; client-supplied player IDs and dice results are never trusted.
- Every client receives its own `LudoPublicView`; legal token choices are included only for the active player.
- Unexpected disconnects retain the seat for up to 120 seconds. A player who fails to reconnect remains in the game as disconnected, and timeout autoplay advances their turns.

## Messages

Client to server:
- `ready`: `{ ready: boolean }`
- `set_options`: `{ maxPlayers: 2 | 3 | 4, turnTimerSeconds: 0 | 30 | 45 | 60 | 90 }` (host only)
- `start`: no payload (host only)
- `game_action`: `{ type: 'roll' }` or `{ type: 'move_token', tokenIndex: 0 | 1 | 2 | 3 }`

Server to client:
- `lobby_state`, `game_started`, `game_state`, `game_events`, `turn_timer`, `turn_timed_out`, and `room_error`

The mobile development screen uses `EXPO_PUBLIC_GAME_SERVER_URL`. Use `http://10.0.2.2:2567` for the Android emulator, or your computer's LAN IP for a phone on the same Wi-Fi network.

## Deployment

No hosting provider is configured or provisioned. Deploy only after the owner selects a provider that meets the zero-cost requirement or explicitly approves a price. The current server is a single-process implementation; horizontal scaling requires a shared Colyseus presence/driver configuration before using multiple instances.
