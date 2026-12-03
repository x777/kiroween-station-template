import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createStationClock } from "./station-clock";
import { neverSleep, queuedClock } from "./testing";

describe("station clock", () => {
  // Feature: broadcast-engine, Property 2: For all device-clock skews and server times, after a successful sync the reported Station_Time is within rttMs + 1000 ms of the server's UTC time.
  it("Property 2: station time stays within rtt + 1000 ms of server UTC", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_000_000_000_000, max: 3_000_000_000_000 }), // device t0
        fc.integer({ min: -10 * 365 * 86_400_000, max: 10 * 365 * 86_400_000 }), // skew: server - device
        fc.integer({ min: 0, max: 10_000 }), // rtt
        fc.double({ min: 0, max: 1, noNaN: true }), // where in the round trip the server stamped
        fc.integer({ min: 0, max: 999 }), // Date-header style truncation to whole seconds
        fc.integer({ min: 0, max: 3_600_000 }), // later elapsed time
        async (t0, skew, rtt, stampAt, truncation, later) => {
          const t1 = t0 + rtt;
          const stampedTrue = t0 + Math.round(stampAt * rtt) + skew;
          const reported = stampedTrue - Math.min(truncation, stampedTrue);
          const clock = createStationClock({
            now: queuedClock([t0, t1, t1 + later]),
            fetchServerTime: async () => reported,
            sleep: neverSleep,
          });
          await clock.sync();
          const deviceNow = t1 + later;
          const serverUtcNow = deviceNow + skew;
          expect(Math.abs(clock.now() - serverUtcNow)).toBeLessThanOrEqual(rtt + 1000);
        },
      ),
      { numRuns: 100 },
    );
  });
});
