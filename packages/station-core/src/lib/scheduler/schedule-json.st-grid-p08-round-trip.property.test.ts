// Feature: station-template, multi-block run of broadcast-engine Property 8: JSON round-trip
// The check of schedule-json.p08-round-trip on random Block_Grids (station-template task 8.11): parsing the
// serialised schedule gives a schedule deep-equal to the original, whatever block ids the grid uses.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { parseSchedule, serializeSchedule } from "./schedule-json";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("schedule JSON on a Block_Grid", () => {
  it("multi-block Property 8: JSON round-trip", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs }) => {
        const schedule = buildSchedule(inputs).schedule;
        expect(parseSchedule(serializeSchedule(schedule))).toStrictEqual(schedule);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);

  it("still rejects an item without a block id", () => {
    const item = { id: "x", type: "music", startMs: 0, durationMs: 1, endMs: 1 };
    expect(() => parseSchedule(JSON.stringify({ date: "2026-12-01", seed: 1, items: [item] }))).toThrow(/items\[0\]: unknown blockId/);
    expect(() => parseSchedule(JSON.stringify({ date: "2026-12-01", seed: 1, items: [{ ...item, blockId: "" }] }))).toThrow(/unknown blockId/);
    expect(parseSchedule(JSON.stringify({ date: "2026-12-01", seed: 1, items: [{ ...item, blockId: "morning-hymnal" }] })).items[0]!.blockId).toBe("morning-hymnal");
  });
});
