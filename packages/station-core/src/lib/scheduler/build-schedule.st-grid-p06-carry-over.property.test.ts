// Feature: station-template, multi-block run of broadcast-engine Property 6: an overrunning last item carries into the next day
// The check of build-schedule.p06-carry-over on random Block_Grids (station-template task 8.11): building the next
// date with the previous day's overrunning last item as the carry-over starts the next schedule exactly at its end.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS } from "./testing/helpers";
import type { ScheduleItem } from "./types";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 6: an overrunning last item carries into the next day", () => {
    fc.assert(
      fc.property(arbGridCase, fc.integer({ min: 1, max: 600_000 }), ({ inputs }, overrunMs) => {
        const base = { ...inputs };
        delete base.carryOverItem;
        const today = buildSchedule(base).schedule;
        const nextDate = addDays(inputs.scheduleDate, 1);
        const nextMidnight = midnightUtc(nextDate);
        const last = today.items[today.items.length - 1]!;
        // Each day ends exactly at midnight, so stretch the last item to exercise the carry-over path.
        const carry: ScheduleItem =
          last.endMs > nextMidnight ? last : { ...last, durationMs: nextMidnight + overrunMs - last.startMs, endMs: nextMidnight + overrunMs };
        const next = buildSchedule({ ...base, scheduleDate: nextDate, carryOverItem: carry }).schedule;
        expect(next.items[0]!.startMs).toBe(carry.endMs);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
