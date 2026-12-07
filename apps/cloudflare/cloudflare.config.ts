import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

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
      GIT_COMMIT_SHA: bindings.text(process.env.GIT_COMMIT_SHA ?? 'unknown'),
    },
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.1 },
    },
  },
}));
