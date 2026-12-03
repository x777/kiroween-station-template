// Feature: station-template, multi-block run of broadcast-engine Property 5: contiguous, covering, well-formed timeline
// The check of build-schedule.p05-timeline on random Block_Grids of 1 to 8 blocks (station-template task 8.11):
// items are ordered and contiguous, the first starts at midnight UTC (or the carry-over end), the last ends at or
// after the next midnight, every durationMs is a positive integer, and every item carries a block of the grid.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { DAY, NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 5: contiguous, covering, well-formed timeline", () => {
    fc.assert(
      fc.property(arbGridCase, ({ config, inputs }) => {
        const { items } = buildSchedule(inputs).schedule;
        const midnight = midnightUtc(inputs.scheduleDate);
        const ids = new Set(config.blocks.map((b) => b.id));
        expect(items.length).toBeGreaterThan(0);
        expect(items[0]!.startMs).toBe(inputs.carryOverItem ? inputs.carryOverItem.endMs : midnight);
        expect(items[items.length - 1]!.endMs).toBeGreaterThanOrEqual(midnight + DAY);
        items.forEach((it, i) => {
          ok(Number.isInteger(it.durationMs) && it.durationMs > 0, () => `item ${i}: bad duration ${it.durationMs}`);
          ok(it.endMs === it.startMs + it.durationMs, () => `item ${i}: endMs != startMs + durationMs`);
          ok(ids.has(it.blockId), () => `item ${i}: blockId ${it.blockId}`);
          ok(i === 0 || it.startMs === items[i - 1]!.endMs, () => `item ${i}: not contiguous`);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
