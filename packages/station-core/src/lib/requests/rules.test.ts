// station-template task 9.14 (Req 2.5, 8.1 to 8.4): the request line reads its limits and cadence from Request_Rules.
// The defaults equal today's constants, an omitted field takes its default, a station's limits reach moderation, the
// rate limit, the queue, the TTL and the lead time, and a per-block cadence caps request reads per block occurrence.
import { describe, expect, it } from "vitest";
import { legacyStationConfig } from "../../test/legacy-station";
import { rootStationContent } from "../../test/station-config";
import { createStation } from "../config/create-station";
import { airLogView } from "./air-log";
import {
  AIR_LEAD_MS,
  DEDICATION_MAX,
  DISPLAY_NAME_MAX,
  NETWORK_RATE_LIMIT_COUNT,
  QUEUE_CAPACITY,
  RATE_LIMIT_COUNT,
  RATE_LIMIT_WINDOW_MS,
  REQUEST_TTL_MS,
} from "./constants";
import { moderate } from "./moderation";
import { recordSubmission, withinRateLimit } from "./rate-limit";
import { DEFAULT_REQUEST_RULES, cadenceFor, requestRulesOf, type RequestRules } from "./rules";
import { blockOccurrenceKey, selectRequests } from "./selector";
import { statusOf } from "./status";
import { emptyState } from "./store";
import { submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { DAY, START, TRACK_A, baseSchedule, blockConfig, licenses, playlist, selectorCtx } from "./testing/fixtures";
import type { AirAssignment, RequestRecord2, Schedule } from "./types";

const rules = (over: Partial<RequestRules>): RequestRules => ({ ...DEFAULT_REQUEST_RULES, ...over });
const config = (limits: Record<string, number>, extra: { cadence?: number; blockCadence?: Record<string, number> } = {}) => {
  const c = legacyStationConfig();
  c.requests.limits = limits;
  if (extra.cadence !== undefined) c.requests.cadence = extra.cadence;
  for (const b of c.blocks) if (extra.blockCadence?.[b.id] !== undefined) b.requestCadence = extra.blockCadence[b.id];
  return c;
};

describe("DEFAULT_REQUEST_RULES and requestRulesOf", () => {
  it("defaults equal today's constants, with no cadence cap", () => {
    expect(DEFAULT_REQUEST_RULES).toEqual({
      displayNameMax: DISPLAY_NAME_MAX,
      dedicationMax: DEDICATION_MAX,
      ttlMs: REQUEST_TTL_MS,
      airLeadMs: AIR_LEAD_MS,
      perListener: RATE_LIMIT_COUNT,
      perNetwork: NETWORK_RATE_LIMIT_COUNT,
      windowMs: RATE_LIMIT_WINDOW_MS,
      queueCapacity: QUEUE_CAPACITY,
    });
    expect(Object.isFrozen(DEFAULT_REQUEST_RULES)).toBe(true);
    expect(cadenceFor(DEFAULT_REQUEST_RULES, "evening")).toBeUndefined();
  });

  it("gives the legacy station exactly the defaults", () => {
    expect(requestRulesOf(legacyStationConfig())).toEqual(DEFAULT_REQUEST_RULES);
  });

  it("takes the default for every field a station leaves out", () => {
    const r = requestRulesOf(config({ ttlMs: 3_600_000, perListener: 2 }));
    expect(r).toEqual({ ...DEFAULT_REQUEST_RULES, ttlMs: 3_600_000, perListener: 2 });
    const none = legacyStationConfig();
    delete none.requests.limits;
    expect(requestRulesOf(none)).toEqual(DEFAULT_REQUEST_RULES);
  });

  it("reads the station cadence and each block's requestCadence, the block's winning", () => {
    const r = requestRulesOf(config({}, { cadence: 2, blockCadence: { "late-night": 1 } }));
    expect([r.cadence, r.blockCadence]).toEqual([2, { "late-night": 1 }]);
    expect([cadenceFor(r, "late-night"), cadenceFor(r, "evening"), cadenceFor(r, "toString")]).toEqual([1, 2, 2]);
    expect(cadenceFor(requestRulesOf(config({}, { blockCadence: { evening: 3 } })), "late-night")).toBeUndefined();
  });

  it("reach the Request_API content through createStation", () => {
    const c = config({ queueCapacity: 12, airLeadMs: 180_000 }, { cadence: 2 });
    const station = createStation({ config: c, content: rootStationContent() });
    expect(station.requests.requestRules).toEqual({ ...DEFAULT_REQUEST_RULES, queueCapacity: 12, airLeadMs: 180_000, cadence: 2 });
  });
});

describe("the pure request functions read the rules", () => {
  it("moderation measures names and dedications against the station's limits", () => {
    const m = { terms: [], patterns: [] };
    expect(moderate("n".repeat(20), "", m, rules({ displayNameMax: 16 }))).toEqual({ ok: false, reason: "name_too_long" });
    expect(moderate("Ada", "d".repeat(81), m, rules({ dedicationMax: 80 }))).toEqual({ ok: false, reason: "message_too_long" });
    expect(moderate("n".repeat(20), "d".repeat(81), m)).toMatchObject({ ok: true });
  });

  it("the rate limit counts per the station's caps and window", () => {
    const r = rules({ perListener: 1, perNetwork: 5, windowMs: 60_000 });
    let counters = recordSubmission({ byKey: {} }, "l", "n", 0, r);
    expect(withinRateLimit(counters, "l", "n", 59_999, r)).toBe(false);
    expect(withinRateLimit(counters, "l", "n", 60_000, r)).toBe(true);
    // Under today's limits the same listener may still send two more within the hour.
    expect(withinRateLimit(counters, "l", "n", 59_999)).toBe(true);
    counters = recordSubmission(counters, "l2", "n", 1, r);
    expect(withinRateLimit(counters, "l3", "n", 2, rules({ perNetwork: 2 }))).toBe(false);
  });

  it("the Status_Function ends a request at the station's TTL", () => {
    const record: RequestRecord2 = { requestId: "a", listenerKey: "l", networkKey: "n", trackFile: TRACK_A, displayName: "Ada", dedication: "", submittedMs: 0 };
    const short = rules({ ttlMs: 600_000 });
    expect(statusOf(record, { assignments: [] }, 600_000, short)).toEqual({ status: "rejected", reason: "expired" });
    expect(statusOf(record, { assignments: [] }, 600_000)).toEqual({ status: "queued" });
  });

  it("submission rejects once the station's queue is full", () => {
    const crypto = new StubCrypto();
    const ctx = { stationTime: START, crypto, networkAddress: "10.0.0.1", moderation: { terms: [], patterns: [] }, playlist, licenses, blockConfig };
    const body = (n: number) => JSON.stringify({ trackFile: TRACK_A, displayName: "Ada", listenerToken: `listener-token-${n}-abcdefgh` });
    const one = rules({ queueCapacity: 1 });
    const first = submitRequest(emptyState(), body(1), ctx, one);
    expect(first.response.status).toBe("queued");
    expect(submitRequest(first.state, body(2), { ...ctx, networkAddress: "10.0.0.2" }, one).response).toMatchObject({ status: "rejected", reason: "queue_full" });
    expect(submitRequest(first.state, body(2), { ...ctx, networkAddress: "10.0.0.2" }).response.status).toBe("queued");
  });
});

describe("the request cadence", () => {
  const rec = (i: number): RequestRecord2 => ({
    requestId: `r${i}`,
    listenerKey: `l${i}`,
    networkKey: "n",
    trackFile: TRACK_A,
    displayName: "Ada",
    dedication: "",
    submittedMs: START + i,
  });
  const records = [1, 2, 3, 4, 5].map(rec);
  const t = START + 10_000;
  const select = (r: RequestRules, airLog: { assignments: AirAssignment[] } = { assignments: [] }, schedule: Schedule = baseSchedule()) =>
    selectRequests({ ...selectorCtx(), active: records, airLog, baseSchedule: schedule, stationTime: t }, r);

  it("leaves the reads unbounded without one, as before", () => {
    expect(select(DEFAULT_REQUEST_RULES).assignments).toHaveLength(5);
  });

  it("caps request reads per block occurrence, the Air_Log's included", () => {
    const two = select(rules({ cadence: 2 }));
    expect(two.assignments.map((a) => a.requestId)).toEqual(["r1", "r2"]);
    expect(two.rejections).toEqual([]);
    expect(select(rules({ blockCadence: { evening: 1 }, cadence: 4 })).assignments).toHaveLength(1);
    expect(select(rules({ blockCadence: { "late-night": 1 } })).assignments).toHaveLength(5);
    const aired = select(DEFAULT_REQUEST_RULES).assignments[4]!;
    expect(select(rules({ cadence: 2 }), { assignments: [{ ...aired, requestId: "earlier" }] }).assignments.map((a) => a.requestId)).toEqual(["r1"]);
  });

  it("counts each occurrence on its own: the next day's evening takes its own reads", () => {
    const tomorrow: Schedule = { ...baseSchedule(), items: baseSchedule().items.map((it) => ({ ...it, startMs: it.startMs + 86_400_000, endMs: it.endMs + 86_400_000 })) };
    const today = select(rules({ cadence: 2 })).assignments;
    const r = selectRequests(
      { ...selectorCtx(), active: records, airLog: { assignments: today }, baseSchedule: tomorrow, stationTime: t + 86_400_000 - 600_000 },
      rules({ cadence: 2, ttlMs: 2 * 86_400_000 }),
    );
    expect(r.assignments.map((a) => a.requestId)).toEqual(["r3", "r4"]);
  });

  it("keys an occurrence by its block's daily window start, across midnight", () => {
    const at = (h: number, m = 0, d = 26) => Date.UTC(2026, 10, d, h, m);
    // The legacy late-night window is 23:00 to 03:00: one occurrence across midnight.
    expect(blockOccurrenceKey(blockConfig, "late-night", at(23, 30))).toBe(blockOccurrenceKey(blockConfig, "late-night", at(1, 0, 27)));
    expect(blockOccurrenceKey(blockConfig, "late-night", at(23, 30))).toBe(`late-night@${at(23, 0)}`);
    // Evening runs 03:00 to 23:00: 20:00 today and 04:00 tomorrow are two occurrences.
    expect(blockOccurrenceKey(blockConfig, "evening", at(20))).toBe(`evening@${at(3)}`);
    expect(blockOccurrenceKey(blockConfig, "evening", at(4, 0, 27))).not.toBe(blockOccurrenceKey(blockConfig, "evening", at(20)));
    expect(DAY).toBe("2026-11-26");
  });
});

describe("the Air_Log view", () => {
  it("publishes no assignment that aired after its record's TTL under the station's rules", () => {
    const record: RequestRecord2 = { requestId: "a", listenerKey: "l", networkKey: "n", trackFile: TRACK_A, displayName: "Ada", dedication: "", submittedMs: START };
    const a: AirAssignment = { requestId: "a", airedMs: START + 1_200_000, blockId: "evening", personaId: "evening-host", readText: "Ada asked.", readDurationMs: 9000, trackFile: TRACK_A, assignedMs: START };
    const state = { ...emptyState(), records: { a: record }, airLog: { assignments: [a] } };
    expect(airLogView(state, START + 1_300_000, playlist).assignments).toHaveLength(1);
    expect(airLogView(state, START + 1_300_000, playlist, rules({ ttlMs: 600_000 })).assignments).toHaveLength(0);
    expect(airLogView({ ...state, records: {} }, START + 1_300_000, playlist, rules({ ttlMs: 600_000 })).assignments).toHaveLength(1);
  });
});
