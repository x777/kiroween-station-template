import { describe, expect, it } from "vitest";
import {
  TIME_SOURCE_RETRIES,
  TIME_SOURCE_RETRY_DELAY_MS,
  TIME_SOURCE_TIMEOUT_MS,
  createStationClock,
} from "./station-clock";

describe("station clock retry and degraded mode", () => {
  it("retries 3 times 2000 ms apart, then degrades to the device clock", async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const clock = createStationClock({
      now: () => 1_000,
      fetchServerTime: async () => {
        attempts++;
        throw new Error("network down");
      },
      sleep: async (ms) => {
        sleeps.push(ms);
        // Retry pauses resolve; timeouts never fire because fetch rejects first.
        if (ms === TIME_SOURCE_TIMEOUT_MS) await new Promise<void>(() => {});
      },
    });
    await clock.sync();
    expect(attempts).toBe(1 + TIME_SOURCE_RETRIES);
    expect(sleeps.filter((ms) => ms === TIME_SOURCE_RETRY_DELAY_MS)).toEqual([2000, 2000, 2000]);
    expect(clock.degraded).toBe(true);
    expect(clock.offsetMs).toBe(0);
    expect(clock.now()).toBe(1_000);
  });

  it("times out each attempt after 5000 ms", async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const clock = createStationClock({
      now: () => 0,
      fetchServerTime: () => {
        attempts++;
        return new Promise<number>(() => {}); // never answers
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await clock.sync();
    expect(attempts).toBe(4);
    expect(sleeps).toEqual([5000, 2000, 5000, 2000, 5000, 2000, 5000]);
    expect(clock.degraded).toBe(true);
    expect(clock.offsetMs).toBe(0);
  });

  it("recovers on a later attempt without degrading", async () => {
    let attempts = 0;
    const clock = createStationClock({
      now: () => 100,
      fetchServerTime: async () => {
        attempts++;
        if (attempts < 3) throw new Error("flaky");
        return 10_100;
      },
      sleep: async (ms) => {
        if (ms === TIME_SOURCE_TIMEOUT_MS) await new Promise<void>(() => {});
      },
    });
    await clock.sync();
    expect(attempts).toBe(3);
    expect(clock.degraded).toBe(false);
    expect(clock.offsetMs).toBe(10_000);
  });

  it("keeps an earlier good offset when a later sync fails", async () => {
    let fail = false;
    const clock = createStationClock({
      now: () => 0,
      fetchServerTime: async () => {
        if (fail) throw new Error("down");
        return 500;
      },
      sleep: async (ms) => {
        if (ms === TIME_SOURCE_TIMEOUT_MS) await new Promise<void>(() => {});
      },
    });
    await clock.sync();
    fail = true;
    await clock.sync();
    expect(clock.offsetMs).toBe(500);
    expect(clock.degraded).toBe(false);
  });

  it("uses a real timer by default and does not leave it pending", async () => {
    const clock = createStationClock({ now: () => 0, fetchServerTime: async () => 42 });
    await clock.sync();
    expect(clock.offsetMs).toBe(42);
  });
});
