// Feature: station-template, Property 4: Valid day schedule
// For all valid configs (random grids of 1 to 8 blocks with generated playlists, beds, segments and personas
// consistent with the config) and all Schedule_Dates, buildSchedule returns a Schedule that starts at 00:00:00.000 UTC
// of the date (or at the carry-over item's end), ends at or after the next date's midnight, is contiguous, has positive
// integer durations, carries on every item a blockId present in the grid, and keeps every silence at or below the
// Dead_Air_Bound. Validates: Requirements 5.3, 5.4, 18.1.
import fc from "fast-check";
import { describe, it } from "vitest";
import { midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { arbGridCase } from "./testing/grid-arbitraries";
import { DAY, NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("Property 4: every valid config yields a contiguous, covering day with bounded silence", () => {
    fc.assert(
      fc.property(arbGridCase, ({ config, inputs }) => {
        const { items } = buildSchedule(inputs).schedule;
        const midnight = midnightUtc(inputs.scheduleDate);
        const ids = new Set(config.blocks.map((b) => b.id));
        ok(items.length > 0, "empty schedule");
        ok(items[0]!.startMs === (inputs.carryOverItem ? inputs.carryOverItem.endMs : midnight), "the day does not start at midnight or the carry-over end");
        ok(items[items.length - 1]!.endMs >= midnight + DAY, "the day ends before the next midnight");
        items.forEach((it, i) => {
          ok(Number.isInteger(it.durationMs) && it.durationMs > 0, () => `item ${i}: bad duration ${it.durationMs}`);
          ok(it.endMs === it.startMs + it.durationMs, () => `item ${i}: endMs != startMs + durationMs`);
          ok(i === 0 || it.startMs === items[i - 1]!.endMs, () => `item ${i}: not contiguous`);
          ok(ids.has(it.blockId), () => `item ${i}: block ${it.blockId} is not in the grid`);
          if (it.type === "silence") ok(it.durationMs <= DEAD_AIR_BOUND_MS, () => `item ${i}: ${it.durationMs} ms of silence`);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
