import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    watch: false,
    // Every run also writes the JSON report that `npm run test:baseline` reads, so one test run
    // per check feeds the baseline verify (station-template Req 17.3).
    reporters: ["default", "json"],
    outputFile: { json: fromRoot("./test-results/vitest.json") },
    projects: [
      {
        // The repo scripts: guards, the baseline check, the ESLint config. `extends: false` keeps the root-only options
        // above out of the project.
        extends: false,
        test: {
          name: "repo",
          environment: "node",
          include: ["scripts/**/*.test.ts"],
          // The shared Vitest setup: no test may reach the network (ai-dj-tts Req 12.7, station-template Req 18.5).
          setupFiles: [fromRoot("./packages/station-core/src/test/no-network.setup.ts")],
          // A busy machine must not turn a slow test into a timeout.
          testTimeout: 30_000,
        },
      },
      // @station/core, then every station app.
      "packages/station-core/vitest.config.mts",
      "apps/*/vitest.config.mts",
    ],
  },
});
