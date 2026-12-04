import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [cloudflareTest({ config: true, main: "./src/index.ts" })],
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 15_000,
  },
});
