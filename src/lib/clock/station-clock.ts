import type { EpochMs, StationClock, StationClockDeps, TimeSample } from "./types";

/** Per-attempt Time_Source timeout (Req 1.5). */
export const TIME_SOURCE_TIMEOUT_MS = 5000;
/** Retries after the first attempt (Req 1.5). */
export const TIME_SOURCE_RETRIES = 3;
/** Pause between attempts (Req 1.5). */
export const TIME_SOURCE_RETRY_DELAY_MS = 2000;

export class TimeSourceTimeoutError extends Error {
  constructor() {
    super("time source timed out");
    this.name = "TimeSourceTimeoutError";
  }
}

/** Offset math (Req 1.2): offset = server + rtt/2 - deviceAtReceipt. */
export function computeSample(serverUtcMs: EpochMs, sentAt: EpochMs, receivedAt: EpochMs): TimeSample {
  const rttMs = Math.max(0, receivedAt - sentAt);
  return { serverUtcMs, rttMs, offsetMs: serverUtcMs + rttMs / 2 - receivedAt };
}

function withTimeout<T>(p: Promise<T>, ms: number, sleep?: (ms: number) => Promise<void>): Promise<T> {
  if (sleep) {
    return Promise.race([
      p,
      sleep(ms).then(() => {
        throw new TimeSourceTimeoutError();
      }),
    ]);
  }
  let handle: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new TimeSourceTimeoutError()), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(handle));
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createStationClock(deps: StationClockDeps): StationClock {
  let best: TimeSample | null = null;
  let degraded = false;

  async function attempt(): Promise<TimeSample> {
    const sentAt = deps.now();
    const serverUtcMs = await withTimeout(deps.fetchServerTime(), TIME_SOURCE_TIMEOUT_MS, deps.sleep);
    if (typeof serverUtcMs !== "number" || !Number.isFinite(serverUtcMs)) {
      throw new Error("time source returned a non-numeric time");
    }
    return computeSample(serverUtcMs, sentAt, deps.now());
  }

  return {
    async sync() {
      const sleep = deps.sleep ?? defaultSleep;
      for (let i = 0; i <= TIME_SOURCE_RETRIES; i++) {
        if (i > 0) await sleep(TIME_SOURCE_RETRY_DELAY_MS);
        try {
          const sample = await attempt();
          // Keep the smallest round trip seen this session (Req 1.7).
          if (best === null || sample.rttMs < best.rttMs) best = sample;
          degraded = false;
          return;
        } catch {
          // try again
        }
      }
      // All attempts failed. With no earlier good sample, run on the device clock (Req 1.6).
      if (best === null) degraded = true;
    },
    now() {
      return deps.now() + (best?.offsetMs ?? 0);
    },
    get offsetMs() {
      return best?.offsetMs ?? 0;
    },
    get degraded() {
      return degraded;
    },
    get bestRttMs() {
      return best?.rttMs ?? null;
    },
  };
}
