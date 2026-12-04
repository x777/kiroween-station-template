// Feature: station-template, Property 13: Request rules from config
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { advance } from "./advance";
import { rateKey } from "./rate-limit";
import { DEFAULT_REQUEST_RULES, REQUEST_LIMIT_KEYS, cadenceFor, type RequestRules } from "./rules";
import { blockOccurrenceKey } from "./selector";
import { isActive, statusOf } from "./status";
import { emptyState } from "./store";
import { listenerKeyOf, networkKeyOf, submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { START, TRACK_A, TRACK_B, baseSchedule, blockConfig, eveningAllDay, licenses, playlist, selectorCtx } from "./testing/fixtures";
import type { RequestState } from "./types";

// Station rules unlike today's: every limit drawn from a range around it, with or without a cadence.
const arbRules: fc.Arbitrary<RequestRules> = fc
  .record({
    displayNameMax: fc.integer({ min: 4, max: 32 }),
    dedicationMax: fc.integer({ min: 10, max: 200 }),
    ttlMs: fc.integer({ min: 60_000, max: 3_600_000 }),
    airLeadMs: fc.integer({ min: 0, max: 600_000 }),
    perListener: fc.integer({ min: 1, max: 5 }),
    perNetwork: fc.integer({ min: 1, max: 8 }),
    windowMs: fc.integer({ min: 30_000, max: 7_200_000 }),
    queueCapacity: fc.integer({ min: 1, max: 6 }),
    cadence: fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
  })
  .map(({ cadence, ...limits }): RequestRules => (cadence === undefined ? limits : { ...limits, cadence }))
  .filter((r) => r.cadence !== undefined || REQUEST_LIMIT_KEYS.some((k) => r[k] !== DEFAULT_REQUEST_RULES[k]));

const arbStep = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("submit" as const),
      listener: fc.integer({ min: 0, max: 8 }),
      network: fc.integer({ min: 0, max: 4 }),
      track: fc.constantFrom(TRACK_A, TRACK_B, "public/audio/music/nope.wav"),
      name: fc.constantFrom("Ada", "Moth", "", "idiot", "The Night Owl Listener"),
      dedication: fc.constantFrom("", "for the late shift", "x".repeat(60)),
    }),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("advance" as const) }) },
);

/** Most stamps in any rolling window [s, s + windowMs). */
const maxInWindow = (stamps: readonly number[], windowMs: number) => Math.max(0, ...stamps.map((s) => stamps.filter((x) => x >= s && x < s + windowMs).length));

describe("Request_Rules", () => {
  it("Property 13: a station's rules bound each listener's accepted submissions per window and the active queue, and end every request by its TTL", () => {
    const schedule = baseSchedule(60);
    const ctx = selectorCtx();
    // size "max" lets a sequence use its whole length; the default keeps it near 10 steps, too few to fill most queues.
    const seen = { queued: 0, assigned: 0, queueFull: 0, expired: 0, capped: 0 };
    fc.assert(
      fc.property(arbRules, fc.array(fc.tuple(arbStep, fc.integer({ min: 0, max: 300_000 })), { maxLength: 60, size: "max" }), (rules, steps) => {
        let state: RequestState = emptyState();
        const crypto = new StubCrypto();
        const accepted = new Map<number, number[]>();
        let t = START;
        for (const [step, dt] of steps) {
          t += dt;
          if (step.kind === "advance") state = advance(state, schedule, t, ctx, rules).state;
          else {
            const token = `listener-token-${step.listener}-abcdefgh`;
            const address = `10.2.${step.network}.1`;
            const body = JSON.stringify({ trackFile: step.track, displayName: step.name, dedication: step.dedication, listenerToken: token });
            const res = submitRequest(state, body, { stationTime: t, crypto, networkAddress: address, moderation: { terms: ["idiot"], patterns: [] }, playlist, licenses, blockConfig: eveningAllDay }, rules);
            state = res.state;
            if (res.response.status === "queued") accepted.set(step.listener, [...(accepted.get(step.listener) ?? []), t]);
            if (res.response.reason === "queue_full") seen.queueFull++;
            // The counters hold every submission that passed the rate-limit check, rejected ones included (Req 4.4).
            const trailing = (key: string) => (state.counters.byKey[key] ?? []).filter((s) => t - s < rules.windowMs).length;
            ok(trailing(rateKey("listener", listenerKeyOf(crypto, token))) <= rules.perListener, () => `listener ${step.listener} over ${rules.perListener} at ${t}`);
            ok(trailing(rateKey("network", networkKeyOf(crypto, address))) <= rules.perNetwork, () => `network ${step.network} over ${rules.perNetwork} at ${t}`);
          }
          const active = Object.values(state.records).filter((r) => isActive(r, state.airLog, t, rules)).length;
          ok(active <= rules.queueCapacity, () => `${active} active requests over ${rules.queueCapacity} at ${t}`);
        }

        for (const [listener, stamps] of accepted) {
          ok(maxInWindow(stamps, rules.windowMs) <= rules.perListener, () => `listener ${listener} accepted ${stamps.join(", ")} within ${rules.windowMs} ms`);
          seen.queued += stamps.length;
        }
        // Every request is aired or rejected by its TTL, and every assignment airs inside the lead time and the TTL.
        for (const r of Object.values(state.records)) {
          const s = statusOf(r, state.airLog, r.submittedMs + rules.ttlMs, rules);
          ok(s.status === "aired" || s.status === "rejected", () => `${r.requestId} is ${s.status} at its TTL`);
          if (s.reason === "expired") seen.expired++;
        }
        const reads = new Map<string, number>();
        for (const a of state.airLog.assignments) {
          const r = state.records[a.requestId];
          ok(r !== undefined && a.airedMs <= r.submittedMs + rules.ttlMs, () => `${a.requestId} airs after its TTL`);
          ok(a.airedMs >= a.assignedMs + rules.airLeadMs, () => `${a.requestId} airs inside the lead time`);
          const key = blockOccurrenceKey(blockConfig, a.blockId, a.airedMs);
          reads.set(key, (reads.get(key) ?? 0) + 1);
          seen.assigned++;
        }
        const cap = cadenceFor(rules, "evening");
        if (cap !== undefined) {
          for (const [key, n] of reads) ok(n <= cap, () => `${n} request reads in ${key} over the cadence ${cap}`);
          if ([...reads.values()].some((n) => n === cap)) seen.capped++;
        }
      }),
      { numRuns: NUM_RUNS },
    );
    ok(seen.queued > 0 && seen.assigned > 0 && seen.queueFull > 0 && seen.expired > 0 && seen.capped > 0, () => `outcomes not all exercised: ${JSON.stringify(seen)}`);
  }, 60_000);
});
