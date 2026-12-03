import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS } from "./testing/helpers";
import type { ScheduleItem } from "./types";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 6: For all dates whose last schedule item ends after midnight UTC, building the next date's schedule with that item as the carry-over starts the next schedule's first item exactly at the carry-over item's end time.
  it("Property 6: an overrunning last item carries into the next day", () => {
    fc.assert(
      fc.property(arbScheduleInputs, fc.integer({ min: 1, max: 600_000 }), ({ inputs }, overrunMs) => {
        const base = { ...inputs };
        delete base.carryOverItem;
        const today = buildSchedule(base).schedule;
        const nextDate = addDays(inputs.scheduleDate, 1);
        const nextMidnight = midnightUtc(nextDate);
        const last = today.items[today.items.length - 1]!;

        // This engine aligns each day to end exactly at midnight, so a real overrun is rare;
        // when the last item does not overrun, stretch it to exercise the carry-over path.
        const carry: ScheduleItem =
          last.endMs > nextMidnight ? last : { ...last, durationMs: nextMidnight + overrunMs - last.startMs, endMs: nextMidnight + overrunMs };

        const next = buildSchedule({ ...base, scheduleDate: nextDate, carryOverItem: carry }).schedule;
        expect(next.items[0]!.startMs).toBe(carry.endMs);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
