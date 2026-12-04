import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { advance } from "./advance";
import { QUEUE_CAPACITY } from "./constants";
import { isActive } from "./status";
import { emptyState } from "./store";
import { submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { START, TRACK_A, TRACK_B, baseSchedule, eveningAllDay, licenses, playlist, selectorCtx } from "./testing/fixtures";
import type { RequestState } from "./types";

const arbStep = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("submit" as const),
      listener: fc.integer({ min: 0, max: 40 }),
      network: fc.integer({ min: 0, max: 30 }),
      track: fc.constantFrom(TRACK_A, TRACK_B, "public/audio/music/nope.wav"),
      name: fc.constantFrom("Ada", "Moth", "", "idiot"),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("advance" as const) }) },
);

describe("queue capacity", () => {
  // Feature: listener-requests, Property 6: Queue-capacity bound
  it("Property 6: Active_Requests station-wide never exceed QUEUE_CAPACITY across submissions, selections and time", () => {
    const schedule = baseSchedule(60);
    const ctx = selectorCtx();
    fc.assert(
      fc.property(fc.array(fc.tuple(arbStep, fc.integer({ min: 0, max: 240_000 })), { maxLength: 80 }), (steps) => {
        let state: RequestState = emptyState();
        const crypto = new StubCrypto();
        let t = START;
        for (const [step, dt] of steps) {
          t += dt;
          if (step.kind === "advance") state = advance(state, schedule, t, ctx).state;
          else {
            const body = JSON.stringify({ trackFile: step.track, displayName: step.name, listenerToken: `token-${step.listener}-abcdefghijk` });
            state = submitRequest(state, body, { stationTime: t, crypto, networkAddress: `10.1.${step.network}.1`, moderation: { terms: ["idiot"], patterns: [] }, playlist, licenses, blockConfig: eveningAllDay }).state;
          }
          const active = Object.values(state.records).filter((r) => isActive(r, state.airLog, t)).length;
          ok(active <= QUEUE_CAPACITY, () => `${active} active requests at ${t}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
