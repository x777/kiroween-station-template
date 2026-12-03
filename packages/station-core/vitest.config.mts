import { defineConfig } from "vitest/config";

// The @station/core test project. The root vitest.config.mts lists this file in `test.projects`, so the root
// `npm test` runs it with every other project; `npm test -w @station/core` runs it alone. Core modules import
// each other through relative paths, so there is no `@` alias here (station-template Req 1.5).
export default defineConfig({
  test: {
    name: "core",
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // No test may reach the network (ai-dj-tts Req 12.7, station-template Req 18.5).
    setupFiles: ["src/test/no-network.setup.ts"],
    // The property tests are CPU-bound and run in parallel with every other file, so on a busy machine a run that
    // takes 3 s alone can pass Vitest's 5 s default. A wider default keeps a slow run from failing as a timeout.
    testTimeout: 30_000,
  },
});
