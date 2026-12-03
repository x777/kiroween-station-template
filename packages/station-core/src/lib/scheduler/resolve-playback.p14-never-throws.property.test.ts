import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { resolvePlayback } from "./resolve-playback";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";
import type { NowPlaying, Schedule } from "./types";

const arbTime = fc.oneof(
  fc.integer({ min: -1e15, max: 1e15 }),
  fc.double(),
  fc.constantFrom(Number.NaN, Infinity, -Infinity),
  fc.anything(),
);

const arbMalformedSchedule = fc.oneof(
  fc.anything(),
  fc.record({ date: fc.string(), seed: fc.anything(), items: fc.array(fc.anything(), { maxLength: 5 }) }),
  fc.record({
    items: fc.array(
      fc.record({
        id: fc.oneof(fc.string(), fc.anything()),
        type: fc.oneof(fc.constantFrom("music", "dj", "ident", "bed", "silence"), fc.anything()),
        startMs: fc.oneof(fc.integer(), fc.double(), fc.anything()),
        endMs: fc.oneof(fc.integer(), fc.double(), fc.anything()),
        durationMs: fc.oneof(fc.integer(), fc.anything()),
        blockId: fc.oneof(fc.constantFrom("evening", "late-night"), fc.anything()),
        assetFile: fc.oneof(fc.string(), fc.anything()),
        speechText: fc.oneof(fc.string(), fc.anything()),
      }),
      { maxLength: 6 },
    ),
  }),
);

const arbUnavailable = fc.oneof(
  fc.constant(new Set<string>()),
  fc.array(fc.string()).map((xs) => new Set(xs)),
  fc.anything(),
);

function checkShape(r: NowPlaying) {
  ok(r && typeof r === "object", "no result");
  ok(r.item && Number.isFinite(r.item.startMs) && Number.isFinite(r.item.endMs), "result item has no finite times");
  ok(Number.isFinite(r.offsetMs), "offset is not finite");
  if (r.status === "error") {
    ok(typeof r.errorCode === "string" && r.errorCode !== "", "error without an error code");
    ok(r.item.type === "silence" && r.item.durationMs <= DEAD_AIR_BOUND_MS, "error fallback is not bounded silence");
  }
}

describe("resolvePlayback", () => {
  // Feature: broadcast-engine, Property 14: For all schedules, Station_Times, and unavailable sets — including malformed or empty schedules — resolvePlayback returns a Now_Playing value and never throws; on internal error it returns a fallback item with an errorCode.
  it("Property 14: never throws on malformed input", () => {
    fc.assert(
      fc.property(arbMalformedSchedule, arbTime, arbUnavailable, (schedule, t, unavailable) => {
        checkShape(resolvePlayback(schedule as Schedule, t as number, unavailable as ReadonlySet<string>));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("Property 14: never throws on real schedules at any time, including outside the day", () => {
    fc.assert(
      fc.property(arbScheduleInputs, arbTime, arbUnavailable, ({ inputs }, t, unavailable) => {
        const { schedule } = buildSchedule(inputs);
        checkShape(resolvePlayback(schedule, t as number, unavailable as ReadonlySet<string>));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
