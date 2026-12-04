import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import type { LicenseRow } from "../licenses/types";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import type { BlockConfig, Playlist } from "../scheduler/types";
import { emptyState } from "./store";
import { submitRequest } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIDNIGHT = Date.UTC(2026, 10, 26);
const hhMm = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const label = (blockId: string) => `The ${blockId} show`;

/** A grid of 1 to 6 blocks, tracks spread over them (some in none, some not approved), and a time near a block start. */
const arbCase = fc.uniqueArray(fc.integer({ min: 0, max: 23 }), { minLength: 1, maxLength: 6 }).chain((starts) =>
  fc.record({
    starts: fc.constant(starts),
    tracks: fc.array(fc.record({ blocks: fc.subarray(starts), approved: fc.boolean() }), { minLength: 1, maxLength: 5 }),
    pick: fc.nat(),
    tod: fc.oneof(fc.integer({ min: 0, max: DAY - 1 }), fc.tuple(fc.constantFrom(...starts), fc.constantFrom(-1, 0, 1)).map(([h, d]) => (h * HOUR + d + DAY) % DAY)),
  }),
);

describe("submission during a block", () => {
  // Feature: listener-requests, Property 24: Queued only in the track's own block
  it("Property 24: a request is queued only if its track is schedulable in the current block, else it names another block's show", () => {
    const seen = { queued: 0, off_block: 0, not_in_catalog: 0 };
    fc.assert(
      fc.property(arbCase, ({ starts, tracks, pick, tod }) => {
        const blockConfig: BlockConfig = {
          blocks: starts.map((h) => ({ blockId: `b${h}`, personaId: "host", start: hhMm(h), beds: [], playlistRules: { allowDjSlots: true } })),
        };
        const file = (i: number) => `public/audio/music/t${i}.mp3`;
        const playlist: Playlist = { entries: tracks.flatMap((t, i) => t.blocks.map((h) => ({ file: file(i), blockId: `b${h}`, durationMs: 60_000 }))) };
        const assets = tracks.map(
          (t, i): LicenseRow => ({ file: file(i), kind: "music", title: `Song ${i}`, artist: "Band", license: "CC0-1.0", sourceUrl: "https://example.org/cc0", dateAdded: "2026-11-26", allowed: t.approved }),
        );
        const i = pick % tracks.length;
        const { state, response } = submitRequest(
          emptyState(),
          JSON.stringify({ trackFile: file(i), displayName: "Ada", listenerToken: "listener-token-0123456789" }),
          {
            stationTime: MIDNIGHT + tod,
            crypto: new StubCrypto(),
            networkAddress: "10.0.0.1",
            moderation: { terms: [], patterns: [] },
            playlist,
            licenses: indexManifest({ version: 1, assets }),
            blockConfig,
            showLabels: Object.fromEntries(starts.map((h) => [`b${h}`, label(`b${h}`)])),
          },
        );
        // The block on air is the one that started last; before the first start it is the latest of the day before.
        const begun = starts.filter((h) => h * HOUR <= tod);
        const current = Math.max(...(begun.length ? begun : starts));
        const track = tracks[i]!;
        const expected = !track.approved || track.blocks.length === 0 ? "not_in_catalog" : track.blocks.includes(current) ? "queued" : "off_block";
        const got = response.status === "queued" ? "queued" : response.reason;
        ok(got === expected, () => `${hhMm(current)} block at ${tod}: expected ${expected}, got ${got}`);
        ok(Object.values(state.records).every((r) => (r.rejectReason === undefined) === (expected === "queued")), "stored record disagrees with the response");
        ok(
          expected === "off_block" ? track.blocks.some((h) => response.airsIn === label(`b${h}`)) : response.airsIn === undefined,
          () => `${expected} names ${response.airsIn}`,
        );
        seen[expected]++;
      }),
      { numRuns: NUM_RUNS },
    );
    ok(seen.queued > 0 && seen.off_block > 0 && seen.not_in_catalog > 0, () => `outcomes not all exercised: ${JSON.stringify(seen)}`);
  });
});
