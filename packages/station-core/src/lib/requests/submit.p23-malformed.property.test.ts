import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { MAX_BODY_BYTES } from "./constants";
import { emptyState } from "./store";
import { submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { START, TRACK_A, blockConfig, licenses, playlist } from "./testing/fixtures";

const TOKEN = "listener-token-0123456789";
const good = { trackFile: TRACK_A, displayName: "Ada", dedication: "for you", listenerToken: TOKEN };
const notString = fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }), fc.object({ maxDepth: 1 }));

const arbMalformed = fc.oneof(
  // Not JSON at all.
  fc.string({ maxLength: 50 }).filter((s) => {
    try {
      JSON.parse(s);
      return false;
    } catch {
      return true;
    }
  }),
  // JSON that is not an object.
  fc.oneof(fc.integer(), fc.string(), fc.constant(null), fc.array(fc.integer(), { maxLength: 3 })).map((v) => JSON.stringify(v)),
  // Missing a required field.
  fc.constantFrom("trackFile", "displayName", "listenerToken").map((k) => {
    const o: Record<string, unknown> = { ...good };
    delete o[k];
    return JSON.stringify(o);
  }),
  // Wrong type for one field.
  fc.tuple(fc.constantFrom("trackFile", "displayName", "listenerToken", "dedication"), notString).map(([k, v]) => JSON.stringify({ ...good, [k]: v })),
  // Over MAX_BODY_BYTES (multi-byte characters count as bytes).
  fc.integer({ min: 1, max: 600 }).chain((extra) =>
    fc.constantFrom("x", "\u00e9", "\u263e").map((ch) => {
      const base = JSON.stringify({ ...good, dedication: "" });
      const pad = ch.repeat(Math.ceil((MAX_BODY_BYTES - base.length + extra) / new TextEncoder().encode(ch).length));
      return JSON.stringify({ ...good, dedication: pad });
    }),
  ),
);

describe("submission validation", () => {
  // Feature: listener-requests, Property 23: Malformed submission rejected
  it("Property 23: invalid JSON, oversize bodies, missing fields or wrong types are rejected with malformed_request", () => {
    fc.assert(
      fc.property(arbMalformed, (body) => {
        const before = emptyState();
        const { state, response } = submitRequest(before, body, {
          stationTime: START,
          crypto: new StubCrypto(),
          networkAddress: "10.0.0.1",
          moderation: { terms: [], patterns: [] },
          playlist,
          licenses,
          blockConfig,
        });
        ok(response.status === "rejected" && response.reason === "malformed_request", () => `${body.slice(0, 80)} -> ${JSON.stringify(response)}`);
        ok(Object.keys(state.counters.byKey).length === 0, "malformed body counted toward the rate limit");
        for (const r of Object.values(state.records)) ok(r.rejectReason === "malformed_request" && r.displayName === "", "stored a non-rejected record");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
