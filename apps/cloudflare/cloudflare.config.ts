import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

const gitCommitSha =
  (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.GIT_COMMIT_SHA ?? 'unknown';

export default defineConfig(({ mode }) => ({
  accountId: '08731348d4b004a5d2fc4d47d16156b6',
  worker: {
    name: 'friendly-clash-room-server',
    entrypoint,
    compatibilityDate: '2026-12-04',
    compatibilityFlags: ['enable_ctx_exports'],
    exports: {
      LudoRoom: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      SUPABASE_URL: mode === 'test' ? bindings.text('https://friendly-clash.test') : bindings.secret(),
      SUPABASE_PUBLISHABLE_KEY: mode === 'test' ? bindings.text('test-publishable-key') : bindings.secret(),
      RESULTS_HMAC_SECRET:
        mode === 'test' ? bindings.text('friendly-clash-test-results-hmac-secret-32-bytes-min') : bindings.secret(),
      ROOM_ADMIN_HMAC_SECRET:
        mode === 'test' ? bindings.text('friendly-clash-test-room-admin-hmac-secret-32-bytes-min') : bindings.secret(),
      GIT_COMMIT_SHA: bindings.text(gitCommitSha),
      ...(mode === 'test'
        ? {
            LIVEKIT_URL: bindings.text('wss://friendly-clash.livekit.test'),
            LIVEKIT_API_KEY: bindings.text('APIfriendlyclashtest'),
            LIVEKIT_API_SECRET: bindings.text('friendly-clash-test-livekit-api-secret-32-bytes'),
          }
        : {}),
    },
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.1 },
    },
  },
}));
