// Rate limit (Req 4.1, 4.4, 4.5). Pure: counters in, counters out, no mutation.
import { NETWORK_RATE_LIMIT_COUNT, RATE_LIMIT_COUNT, RATE_LIMIT_WINDOW_MS } from "./constants";
import type { RateCounters } from "./types";

export type RateKind = "listener" | "network";

/** Namespaced counter key, so a Listener_Key never collides with a Network_Key. */
export const rateKey = (kind: RateKind, key: string): string => `${kind === "listener" ? "l" : "n"}:${key}`;

const inWindow = (stamp: number, t: number) => t - stamp < RATE_LIMIT_WINDOW_MS;

function countIn(counters: RateCounters, key: string, t: number): number {
  const stamps = Object.hasOwn(counters.byKey, key) ? counters.byKey[key]! : [];
  return stamps.filter((s) => inWindow(s, t)).length;
}

/** Can another submission be accepted for these keys at stationTime? */
export function withinRateLimit(counters: RateCounters, listenerKey: string, networkKey: string, stationTime: number): boolean {
  return (
    countIn(counters, rateKey("listener", listenerKey), stationTime) < RATE_LIMIT_COUNT &&
    countIn(counters, rateKey("network", networkKey), stationTime) < NETWORK_RATE_LIMIT_COUNT
  );
}

/** Drop stamps outside the rolling window and keys with no stamps left. */
export function pruneCounters(counters: RateCounters, stationTime: number): RateCounters {
  const byKey: Record<string, number[]> = {};
  for (const [k, stamps] of Object.entries(counters.byKey)) {
    const kept = stamps.filter((s) => inWindow(s, stationTime));
    if (kept.length) byKey[k] = kept;
  }
  return { byKey };
}

/**
 * Record one submission that passed the rate-limit check, for both keys. It counts even if
 * moderation or the catalog check rejects it afterwards (Req 4.4).
 */
export function recordSubmission(counters: RateCounters, listenerKey: string, networkKey: string, stationTime: number): RateCounters {
  const next = pruneCounters(counters, stationTime);
  for (const k of [rateKey("listener", listenerKey), rateKey("network", networkKey)]) {
    next.byKey[k] = [...(next.byKey[k] ?? []), stationTime].sort((a, b) => a - b);
  }
  return next;
}
