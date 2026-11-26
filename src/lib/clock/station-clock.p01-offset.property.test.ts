import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createStationClock } from "./station-clock";
import { neverSleep, queuedClock } from "./testing";

describe("station clock", () => {
  // Feature: broadcast-engine, Property 1: For all injected server UTC times, round-trip times, and device-clock readings, the station clock computes offset = serverUtcMs + rttMs/2 - deviceAtReceipt and reports Station_Time = deviceNow + offset.
  it("Property 1: offset and station time follow the documented formula", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 4_000_000_000_000 }), // server UTC
        fc.integer({ min: 0, max: 4_000_000_000_000 }), // device t0
        fc.integer({ min: 0, max: 10_000 }), // rtt
        fc.integer({ min: 0, max: 86_400_000 }), // later elapsed device time
        async (server, t0, rtt, later) => {
          const t1 = t0 + rtt;
          const clock = createStationClock({
            now: queuedClock([t0, t1, t1 + later]),
            fetchServerTime: async () => server,
            sleep: neverSleep,
          });
          await clock.sync();
          const expectedOffset = server + rtt / 2 - t1;
          expect(clock.offsetMs).toBe(expectedOffset);
          expect(clock.now()).toBe(t1 + later + expectedOffset);
          expect(clock.degraded).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
