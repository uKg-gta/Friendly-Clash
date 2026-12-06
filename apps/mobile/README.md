# Friendly Clash mobile app

## Development

Requirements: Node.js 22+ and npm.

Install from the repository root:

```bash
npm ci
```

Google Sign-In and SecureStore require a native development/preview build; they are not available in Expo Go. To avoid repeated EAS build waits, keep using the currently installed preview build during feature implementation and rely on unit/CI checks for code changes. Generate another APK only when a native configuration change requires it or for the final integrated release.

## Room-server connection

The mobile Games screen connects to the deployed Cloudflare Durable Objects room server at `https://friendly-clash-room-server.umangghiria90.workers.dev`. This URL is the app-config fallback; `EXPO_PUBLIC_GAME_SERVER_URL` in the repository-root `.env` can override it for local or alternate environments.

For local development, copy `apps/cloudflare/.dev.vars.example` to `apps/cloudflare/.dev.vars`, set the Supabase project URL and publishable key, then start the Worker:

```bash
npm run dev --workspace @friendly-clash/cloudflare
```

Use the local URL printed by `cf dev` for `EXPO_PUBLIC_GAME_SERVER_URL`. For an Android emulator, use the emulator's host-loopback address for that port; for a physical phone, use the development computer's LAN IP on the same Wi-Fi network.

The original Colyseus server in `apps/server` remains available as the Phase 6 rollback/reference implementation, but the mobile room screen no longer uses it.

The Games tab supports private room creation, room-code joining, host lobby options, ready state, turn intents and a reconnect token stored in SecureStore. The interactive Ludo board arrives in Phase 7.

## Tests and checks

Run:

```bash
npm run typecheck --workspace @friendly-clash/mobile
npm run test --workspace @friendly-clash/mobile
npm run export:android --workspace @friendly-clash/mobile
```
