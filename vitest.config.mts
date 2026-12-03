import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "app/**/*.test.ts"],
    watch: false,
    setupFiles: ["src/test/no-network.setup.ts"],
    // Every run also writes the JSON report that `npm run test:baseline` reads, so one test run
    // per check feeds the baseline verify (station-template Req 17.3).
    reporters: ["default", "json"],
    outputFile: { json: fileURLToPath(new URL("./test-results/vitest.json", import.meta.url)) },
  },
});
