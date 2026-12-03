import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { applyAirLog } from "./overlay";
import { arbOverlayCase } from "./testing/arbitraries";

describe("Air_Log_Overlay", () => {
  // Feature: listener-requests, Property 13: Overlay determinism
  it("Property 13: identical base Schedules and Air_Logs give identical on-air Schedules, whatever the log order", () => {
    fc.assert(
      fc.property(arbOverlayCase, (c) => {
        const ctx = { licenses: c.licenses, blockConfig: c.inputs.blockConfig, playlist: c.inputs.playlist };
        const baseJson = JSON.stringify(c.schedule);
        const a = JSON.stringify(applyAirLog(JSON.parse(baseJson), JSON.parse(JSON.stringify(c.airLog)), ctx));
        const b = JSON.stringify(applyAirLog(JSON.parse(baseJson), JSON.parse(JSON.stringify(c.airLog)), ctx));
        const reversed = JSON.stringify(applyAirLog(c.schedule, { assignments: [...c.airLog.assignments].reverse() }, ctx));
        ok(a === b, "two runs differ");
        ok(a === reversed, "log order changed the result");
        ok(JSON.stringify(c.schedule) === baseJson, "base Schedule was mutated");
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
