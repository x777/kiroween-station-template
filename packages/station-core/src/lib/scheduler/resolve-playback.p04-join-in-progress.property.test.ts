import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { resolvePlayback } from "./resolve-playback";
import { arbScheduleInputs, arbStationTime, arbUnavailableSet } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

const arbCase = arbScheduleInputs.chain(({ inputs }) => {
  const { schedule } = buildSchedule(inputs);
  return fc.record({
    schedule: fc.constant(schedule),
    t: arbStationTime(schedule),
    lookBack: fc.integer({ min: 0, max: 5 * 60_000 }),
    unavailable: arbUnavailableSet(schedule),
  });
});

describe("resolvePlayback", () => {
  // Feature: broadcast-engine, Property 4: For all schedules, all Station_Times T, and all earlier tune-in times T0 ≤ T, the Now_Playing pair computed at T is identical regardless of T0 — the resolver returns the item whose startMs ≤ T < endMs with offset = T - startMs, and at an exact item boundary returns the next item with offset 0.
  it("Property 4: join-in-progress consistency", () => {
    fc.assert(
      fc.property(arbCase, ({ schedule, t, lookBack, unavailable }) => {
        const items = schedule.items;
        const first = items[0]!.startMs;
        const t0 = Math.max(first, t - lookBack);

        // Fresh listener tuning in at T.
        const fresh = resolvePlayback(schedule, t, unavailable);
        const scheduled = items.find((it) => it.startMs <= t && t < it.endMs)!;
        ok(fresh.item.startMs <= t && t < fresh.item.endMs, "item does not contain T");
        ok(fresh.offsetMs === t - fresh.item.startMs, "offset is not T - start");
        ok(fresh.item.startMs >= scheduled.startMs && fresh.item.endMs <= scheduled.endMs, "outside the scheduled slot");
        if (fresh.status === "ok") ok(fresh.item === scheduled, "ok status but not the scheduled item");

        // Listener who tuned in at T0 and has followed the programme item by item since.
        let cur = resolvePlayback(schedule, t0, unavailable);
        let steps = 0;
        while (cur.item.endMs <= t) {
          const boundary = cur.item.endMs;
          cur = resolvePlayback(schedule, boundary, unavailable);
          ok(cur.offsetMs === 0 && cur.item.startMs === boundary, "boundary did not yield the next item at offset 0");
          ok(++steps < 100_000, "walk did not terminate");
        }
        ok(cur.item.id === fresh.item.id && cur.item.startMs === fresh.item.startMs, () => `walker on ${cur.item.id}, fresh on ${fresh.item.id}`);
        ok(t - cur.item.startMs === fresh.offsetMs, "different offsets");
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
