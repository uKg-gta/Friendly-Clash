import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflareTest({
      config: true,
      remoteBindings: false,
      miniflare: {
        bindings: {
          SUPABASE_URL: "https://friendly-clash.test",
          SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
        },
      },
    })],
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 15_000,
  },
});
