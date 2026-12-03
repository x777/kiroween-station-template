// Rate limit (Req 4.1, 4.4, 4.5). Pure: counters in, counters out, no mutation. The caps and the rolling window are
// the station's Request_Rules (station-template task 9.14), today's by default.
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";
import type { RateCounters } from "./types";

export type RateKind = "listener" | "network";

/** Namespaced counter key, so a Listener_Key never collides with a Network_Key. */
export const rateKey = (kind: RateKind, key: string): string => `${kind === "listener" ? "l" : "n"}:${key}`;

const inWindow = (stamp: number, t: number, windowMs: number) => t - stamp < windowMs;

function countIn(counters: RateCounters, key: string, t: number, windowMs: number): number {
  const stamps = Object.hasOwn(counters.byKey, key) ? counters.byKey[key]! : [];
  return stamps.filter((s) => inWindow(s, t, windowMs)).length;
}

/** Can another submission be accepted for these keys at stationTime? */
export function withinRateLimit(counters: RateCounters, listenerKey: string, networkKey: string, stationTime: number, rules: RequestRules = DEFAULT_REQUEST_RULES): boolean {
  return (
    countIn(counters, rateKey("listener", listenerKey), stationTime, rules.windowMs) < rules.perListener &&
    countIn(counters, rateKey("network", networkKey), stationTime, rules.windowMs) < rules.perNetwork
  );
}

/** Drop stamps outside the rolling window and keys with no stamps left. */
export function pruneCounters(counters: RateCounters, stationTime: number, rules: RequestRules = DEFAULT_REQUEST_RULES): RateCounters {
  const byKey: Record<string, number[]> = {};
  for (const [k, stamps] of Object.entries(counters.byKey)) {
    const kept = stamps.filter((s) => inWindow(s, stationTime, rules.windowMs));
    if (kept.length) byKey[k] = kept;
  }
  return { byKey };
}

/**
 * Record one submission that passed the rate-limit check, for both keys. It counts even if
 * moderation or the catalog check rejects it afterwards (Req 4.4).
 */
export function recordSubmission(
  counters: RateCounters,
  listenerKey: string,
  networkKey: string,
  stationTime: number,
  rules: RequestRules = DEFAULT_REQUEST_RULES,
): RateCounters {
  const next = pruneCounters(counters, stationTime, rules);
  for (const k of [rateKey("listener", listenerKey), rateKey("network", networkKey)]) {
    next.byKey[k] = [...(next.byKey[k] ?? []), stationTime].sort((a, b) => a - b);
  }
  return next;
}
