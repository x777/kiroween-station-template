import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// This app's tests. The root vitest.config.mts lists every app as a project, so the root `npm test` runs them with the
// rest; `npm test -w apps/<app>` runs them alone.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    name: "kiro-community-radio",
    environment: "node",
    include: ["src/**/*.test.ts", "app/**/*.test.ts"],
    // No test may reach the network (ai-dj-tts Req 12.7, station-template Req 18.5).
    setupFiles: ["../../packages/station-core/src/test/no-network.setup.ts"],
    // A busy machine must not turn a slow test into a timeout.
    testTimeout: 30_000,
  },
});
