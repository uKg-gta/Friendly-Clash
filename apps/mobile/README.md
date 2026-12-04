# Friendly Clash mobile app

## Development

Requirements: Node.js 22+ and npm.

Install from the repository root:

```bash
npm ci
```

Google Sign-In and SecureStore require a native development/preview build; they are not available in Expo Go. To avoid repeated EAS build waits, keep using the currently installed preview build during feature implementation and rely on unit/CI checks for code changes. Generate another APK only when a native configuration change requires it or for the final integrated release.

## Local room-server connection

Set `EXPO_PUBLIC_GAME_SERVER_URL` in the repository-root `.env` before starting Expo. For the Android emulator use `http://10.0.2.2:2567`; for a physical phone use the development computer's LAN IP on the same Wi-Fi network.

Start the server in another terminal after setting `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`:

```bash
npm run dev --workspace @friendly-clash/server
```

The Games tab supports room creation, room-code joining, host lobby options, ready state, turn intents and a reconnect token stored in SecureStore. The interactive Ludo board arrives in Phase 7.

Metro resolves Colyseus' `ws` dependency through its browser export for the native client, so React Native uses its built-in WebSocket implementation rather than Node-only streams.

## Tests and checks

Run:

```bash
npm run typecheck --workspace @friendly-clash/mobile
npm run test --workspace @friendly-clash/mobile
npm run export:android --workspace @friendly-clash/mobile
```
