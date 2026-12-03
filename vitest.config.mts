import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The shared Vitest setup: no test may reach the network (ai-dj-tts Req 12.7, station-template Req 18.5).
const NO_NETWORK_SETUP = fromRoot("./packages/station-core/src/test/no-network.setup.ts");

export default defineConfig({
  test: {
    watch: false,
    // Every run also writes the JSON report that `npm run test:baseline` reads, so one test run
    // per check feeds the baseline verify (station-template Req 17.3).
    reporters: ["default", "json"],
    outputFile: { json: fromRoot("./test-results/vitest.json") },
    projects: [
      {
        // The root app, until station-template task 10 moves it into apps/godwoken-air: its own folders and
        // the `@` alias for its src/. `extends: false` keeps the root-only options above out of the project.
        extends: false,
        resolve: { alias: { "@": fromRoot("./src") } },
        test: {
          name: "root",
          environment: "node",
          include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "app/**/*.test.ts"],
          setupFiles: [NO_NETWORK_SETUP],
          // As in the core project: a busy machine must not turn a slow test into a timeout.
          testTimeout: 30_000,
        },
      },
      // @station/core: tests under packages/station-core/src and packages/station-core/scripts.
      "packages/station-core/vitest.config.mts",
    ],
  },
});
