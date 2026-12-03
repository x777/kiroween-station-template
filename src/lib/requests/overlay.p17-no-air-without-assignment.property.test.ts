import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { applyAirLog } from "./overlay";
import { arbOverlayCase } from "./testing/arbitraries";

describe("Air_Log_Overlay", () => {
  // Feature: listener-requests, Property 17: No air without assignment
  it("Property 17: a request-read item exists only for a Request_Id with an Air_Assignment in the given log, at its Aired_Time", () => {
    fc.assert(
      fc.property(arbOverlayCase, fc.integer({ min: 0, max: 3 }), (c, drop) => {
        // Also apply a log with some assignments removed: their reads must disappear.
        const log = { assignments: c.airLog.assignments.slice(drop) };
        const out = applyAirLog(c.schedule, log, { licenses: c.licenses, blockConfig: c.inputs.blockConfig, playlist: c.inputs.playlist });
        const seen = new Set<string>();
        for (const it of out.items) {
          if (!it.segmentId?.startsWith("request-")) continue;
          const id = it.segmentId.slice("request-".length);
          ok(!seen.has(id), () => `${id} aired twice`);
          seen.add(id);
          const a = log.assignments.find((x) => x.requestId === id && x.airedMs === it.startMs);
          ok(a !== undefined, () => `read for ${id} at ${it.startMs} has no assignment`);
          ok(it.type === "dj" && it.assetFile === undefined && it.speechText === a!.readText && it.durationMs === a!.readDurationMs, () => `${id}: wrong item`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
