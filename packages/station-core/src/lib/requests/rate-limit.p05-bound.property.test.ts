import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { NETWORK_RATE_LIMIT_COUNT, RATE_LIMIT_COUNT, RATE_LIMIT_WINDOW_MS } from "./constants";
import { emptyState } from "./store";
import { submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { eveningAllDay } from "./testing/fixtures";
import type { RequestState } from "./types";

const TRACK = "public/audio/music/a.mp3";
const licenses = indexManifest({
  version: 1,
  assets: [{ file: TRACK, kind: "music", title: "A", artist: "B", license: "CC0-1.0", sourceUrl: "https://example.org", dateAdded: "2026-11-26", allowed: true }],
});
const playlist = { entries: [{ file: TRACK, blockId: "evening" as const, durationMs: 60_000 }] };
const moderation = { terms: ["idiot"], patterns: [] };

const arbSequence = fc.array(
  fc.record({
    listener: fc.integer({ min: 0, max: 3 }),
    network: fc.integer({ min: 0, max: 2 }),
    gapMs: fc.oneof(fc.integer({ min: 0, max: 60_000 }), fc.integer({ min: 0, max: RATE_LIMIT_WINDOW_MS }), fc.constant(RATE_LIMIT_WINDOW_MS)),
    /** What happens after the rate-limit check. */
    outcome: fc.constantFrom("moderation-reject", "moderation-reject", "catalog-reject", "accept"),
  }),
  { maxLength: 60 },
);

/** Max stamps in any half-open window [s, s + W). */
function maxInWindow(stamps: number[]): number {
  let best = 0;
  for (const s of stamps) best = Math.max(best, stamps.filter((x) => x >= s && x < s + RATE_LIMIT_WINDOW_MS).length);
  return best;
}

describe("rate limit", () => {
  // Feature: listener-requests, Property 5: Rate-limit bound per key
  it("Property 5: submissions passing the rate-limit check per key stay within the cap in every rolling window, rejected ones included", () => {
    fc.assert(
      fc.property(arbSequence, (seq) => {
        let state: RequestState = emptyState();
        const crypto = new StubCrypto();
        let t = Date.UTC(2026, 10, 26);
        const byListener = new Map<number, number[]>();
        const byNetwork = new Map<number, number[]>();
        for (const s of seq) {
          t += s.gapMs;
          const body = JSON.stringify({
            trackFile: s.outcome === "catalog-reject" ? "public/audio/music/missing.mp3" : TRACK,
            displayName: s.outcome === "moderation-reject" ? "idiot" : "Ada",
            listenerToken: `listener-token-${s.listener}-xxxxxxxx`,
          });
          const res = submitRequest(state, body, { stationTime: t, crypto, networkAddress: `10.0.0.${s.network}`, moderation, playlist, licenses, blockConfig: eveningAllDay });
          state = res.state;
          if (res.response.reason === "rate_limited") continue;
          byListener.set(s.listener, [...(byListener.get(s.listener) ?? []), t]);
          byNetwork.set(s.network, [...(byNetwork.get(s.network) ?? []), t]);
        }
        for (const [k, stamps] of byListener) ok(maxInWindow(stamps) <= RATE_LIMIT_COUNT, () => `listener ${k}: ${stamps}`);
        for (const [k, stamps] of byNetwork) ok(maxInWindow(stamps) <= NETWORK_RATE_LIMIT_COUNT, () => `network ${k}: ${stamps}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
