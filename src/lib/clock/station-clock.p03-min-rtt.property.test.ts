import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeSample, createStationClock } from "./station-clock";
import { neverSleep } from "./testing";

describe("station clock", () => {
  // Feature: broadcast-engine, Property 3: For all sequences of time samples taken in a session, the retained Clock_Offset is the offset of the sample with the smallest measured round-trip time.
  it("Property 3: the smallest round-trip sample wins", async () => {
    const arbSample = fc.record({
      server: fc.integer({ min: 0, max: 4_000_000_000_000 }),
      sentAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
      rtt: fc.integer({ min: 0, max: 5_000 }),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(arbSample, { minLength: 1, maxLength: 12 }), async (samples) => {
        const readings: number[] = [];
        for (const s of samples) readings.push(s.sentAt, s.sentAt + s.rtt);
        let r = 0;
        let f = 0;
        const clock = createStationClock({
          now: () => readings[Math.min(r++, readings.length - 1)]!,
          fetchServerTime: async () => samples[f++]!.server,
          sleep: neverSleep,
        });
        for (let i = 0; i < samples.length; i++) await clock.sync();

        let best = samples[0]!;
        for (const s of samples) if (s.rtt < best.rtt) best = s;
        const expected = computeSample(best.server, best.sentAt, best.sentAt + best.rtt);
        expect(clock.offsetMs).toBe(expected.offsetMs);
        expect(clock.bestRttMs).toBe(best.rtt);
      }),
      { numRuns: 100 },
    );
  });
});
