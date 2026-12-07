# Friendly Clash mobile app

## Development

Requirements: Node.js 22+ and npm.

Install from the repository root:

```bash
npm ci
```

Google Sign-In and SecureStore require a native development/preview build; they are not available in Expo Go. To avoid repeated EAS build waits, keep using the currently installed preview build during feature implementation and rely on unit/CI checks for code changes. Generate another APK only when a native configuration change requires it or for the final integrated release.

## Android release versioning

The Android `versionCode` is manually maintained in `apps/mobile/app.json`. It is currently `7`. Before each new Android APK / Play Store release, manually increase it by one; do not derive it from CI runs or commits. Keep the Expo display version (`expo.version`) updated separately when preparing a user-facing release.

## Diagnostics

Open **Profile → Settings → Diagnostics** to view the app version and Android `versionCode`, the Worker `/health` version, and the last saved JavaScript crash. The crash record is stored with Expo SecureStore and can be cleared from that screen.

Crash persistence is best-effort, not guaranteed for fatal JavaScript errors: SecureStore writes are asynchronous, and the native fatal-error handler may terminate the process before the write completes. The app starts the write immediately before delegating to the default fatal handler, but no synchronous durability guarantee is possible through this API.

## Android release versioning

The Android `versionCode` is manually maintained in `apps/mobile/app.json`. It is currently `7`. Before each new Android APK / Play Store release, manually increase it by one; do not derive it from CI runs or commits. Keep the Expo display version (`expo.version`) updated separately when preparing a user-facing release.

## Diagnostics

Open **Profile → Settings → Diagnostics** to view the app version and Android `versionCode`, the Worker `/health` version, and the last saved JavaScript crash. The crash record is stored with Expo SecureStore and can be cleared from that screen.

Crash persistence is best-effort, not guaranteed for fatal JavaScript errors: SecureStore writes are asynchronous, and the native fatal-error handler may terminate the process before the write completes. The app starts the write immediately before delegating to the default fatal handler, but no synchronous durability guarantee is possible through this API.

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
