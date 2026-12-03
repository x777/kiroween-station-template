import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { DAY, NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 5: For all schedules produced by buildSchedule, the items are ordered by startMs, each item's startMs equals the previous item's endMs, the first item starts at midnight UTC of the date (or at the carry-over item's end), the last item ends at or after the next date's midnight, every durationMs is a positive integer, and every item carries a blockId.
  it("Property 5: contiguous, covering, well-formed timeline", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const { items } = buildSchedule(inputs).schedule;
        const midnight = midnightUtc(inputs.scheduleDate);
        expect(items.length).toBeGreaterThan(0);
        expect(items[0]!.startMs).toBe(inputs.carryOverItem ? inputs.carryOverItem.endMs : midnight);
        expect(items[items.length - 1]!.endMs).toBeGreaterThanOrEqual(midnight + DAY);
        items.forEach((it, i) => {
          ok(Number.isInteger(it.durationMs) && it.durationMs > 0, () => `item ${i}: bad duration ${it.durationMs}`);
          ok(it.endMs === it.startMs + it.durationMs, () => `item ${i}: endMs != startMs + durationMs`);
          ok(it.blockId === "evening" || it.blockId === "late-night", () => `item ${i}: blockId ${it.blockId}`);
          ok(i === 0 || it.startMs === items[i - 1]!.endMs, () => `item ${i}: not contiguous`);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
