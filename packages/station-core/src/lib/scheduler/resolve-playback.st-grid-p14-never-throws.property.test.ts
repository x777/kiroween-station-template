// Feature: station-template, multi-block run of broadcast-engine Property 14: never throws on malformed input
// The check of resolve-playback.p14-never-throws with the block ids of random Block_Grids (station-template task
// 8.11): resolvePlayback returns a Now_Playing for real grid schedules at any time, and for malformed schedules whose
// items name grid blocks or anything else; an error result is a bounded silence with an errorCode.
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { resolvePlayback } from "./resolve-playback";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";
import type { NowPlaying, Schedule } from "./types";

const arbTime = fc.oneof(fc.integer({ min: -1e15, max: 1e15 }), fc.double(), fc.constantFrom(Number.NaN, Infinity, -Infinity), fc.anything());
const arbUnavailable = fc.oneof(fc.constant(new Set<string>()), fc.array(fc.string()).map((xs) => new Set(xs)), fc.anything());

const arbMalformed = arbGridCase.chain(({ config }) =>
  fc.record({
    items: fc.array(
      fc.record({
        id: fc.oneof(fc.string(), fc.anything()),
        type: fc.oneof(fc.constantFrom("music", "dj", "ident", "bed", "silence"), fc.anything()),
        startMs: fc.oneof(fc.integer(), fc.double(), fc.anything()),
        endMs: fc.oneof(fc.integer(), fc.double(), fc.anything()),
        durationMs: fc.oneof(fc.integer(), fc.anything()),
        blockId: fc.oneof(fc.constantFrom(...config.blocks.map((b) => b.id)), fc.constant(""), fc.anything()),
        assetFile: fc.oneof(fc.string(), fc.anything()),
        speechText: fc.oneof(fc.string(), fc.anything()),
      }),
      { maxLength: 6 },
    ),
  }),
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

describe("resolvePlayback on a Block_Grid", () => {
  it("multi-block Property 14: never throws on malformed items that name grid blocks", () => {
    fc.assert(
      fc.property(arbMalformed, arbTime, arbUnavailable, (schedule, t, unavailable) => {
        checkShape(resolvePlayback(schedule as unknown as Schedule, t as number, unavailable as ReadonlySet<string>));
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);

  it("multi-block Property 14: never throws on real grid schedules at any time, including outside the day", () => {
    fc.assert(
      fc.property(arbGridCase, arbTime, arbUnavailable, ({ inputs }, t, unavailable) => {
        const { schedule } = buildSchedule(inputs);
        checkShape(resolvePlayback(schedule, t as number, unavailable as ReadonlySet<string>));
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
