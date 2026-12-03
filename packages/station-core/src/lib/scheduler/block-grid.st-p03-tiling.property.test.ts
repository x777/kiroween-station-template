// Feature: station-template, Property 3: Grid tiles the day
// For all valid configs and Schedule_Dates, the intervals produced by normalizeBlocks then resolveBlockIntervals are
// contiguous with no gap and no overlap across the whole resolved span, and intervalAt maps every sampled instant of
// the day to exactly one configured block: the block with the latest start at or before the instant's time of day,
// wrapping past midnight to the latest start. Validates: Requirements 5.1.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizedGridOf } from "../config/block-grid";
import { normalizeBlocks } from "./block-grid";
import { intervalAt, midnightUtc, resolveBlockIntervals } from "./blocks";
import { arbDate } from "./testing/arbitraries";
import { arbValidConfig, gridOracle } from "./testing/grid-arbitraries";
import { DAY, NUM_RUNS, ok } from "./testing/helpers";

const arbCase = arbValidConfig.chain((config) =>
  fc.record({
    config: fc.constant(config),
    date: arbDate,
    offsets: fc.array(fc.integer({ min: 0, max: DAY - 1 }), { minLength: 1, maxLength: 40 }),
  }),
);

describe("block grid", () => {
  it("Property 3: the normalised grid tiles the resolved span and maps each instant of the day to one block", () => {
    fc.assert(
      fc.property(arbCase, ({ config, date, offsets }) => {
        const grid = normalizedGridOf(config);
        const intervals = resolveBlockIntervals(date, grid);
        const midnight = midnightUtc(date);
        const ids = new Set(config.blocks.map((b) => b.id));

        ok(intervals.length > 0, "no intervals");
        ok(intervals[0]!.startMs === midnight - DAY, "the span does not start at the previous midnight");
        ok(intervals[intervals.length - 1]!.endMs === midnight + 2 * DAY, "the span does not end two midnights later");
        intervals.forEach((iv, i) => {
          ok(iv.endMs > iv.startMs, () => `interval ${i} is empty`);
          ok(ids.has(iv.blockId), () => `interval ${i} names ${iv.blockId}, not a configured block`);
          if (i > 0) {
            const prev = intervals[i - 1]!;
            ok(iv.startMs === prev.endMs, () => `interval ${i} leaves a gap or overlaps (${prev.endMs} -> ${iv.startMs})`);
            ok(iv.blockId !== prev.blockId, () => `interval ${i} repeats ${iv.blockId}`);
          }
        });

        // Normalising the normalised grid changes nothing, so the engine may normalise again.
        expect(normalizeBlocks(grid)).toEqual(grid);

        const oracle = gridOracle(config.blocks.map((b) => ({ blockId: b.id, start: b.start })));
        const startsToday = config.blocks.map((b) => midnight + (Number(b.start.slice(0, 2)) * 60 + Number(b.start.slice(3, 5))) * 60_000);
        const samples = [...offsets.map((o) => midnight + o), ...startsToday, ...startsToday.map((s) => s - 1), midnight, midnight + DAY - 1];
        for (const t of samples) {
          if (t < midnight || t >= midnight + DAY) continue;
          const containing = intervals.filter((iv) => iv.startMs <= t && t < iv.endMs);
          ok(containing.length === 1, () => `${new Date(t).toISOString()} lies in ${containing.length} intervals`);
          const iv = intervalAt(t, intervals);
          ok(iv !== undefined && iv === containing[0], () => `intervalAt missed ${new Date(t).toISOString()}`);
          ok(iv.blockId === oracle.blockAt(t), () => `${new Date(t).toISOString()}: ${iv.blockId}, expected ${oracle.blockAt(t)}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
