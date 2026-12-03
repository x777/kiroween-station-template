// Feature: ai-dj-tts, Property 7: Allowed_Mentions come only from Catalog_Tracks
import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { catalogTracks, mentionsFor } from "./catalog";
import { buildSegmentPlan } from "./segment-plan";
import { BLOCK_IDS, arbBlockConfig, arbCatalogCase, arbPersonaPair } from "./testing/arbitraries";

describe("catalog and plan", () => {
  it("Property 7: every Allowed_Mention is the title or artist of a Catalog_Track", () => {
    fc.assert(
      fc.property(arbCatalogCase, arbBlockConfig, arbPersonaPair, fc.string({ maxLength: 6 }), (c, blockConfig, personas, seed) => {
        const licenses = indexManifest({ version: 1, assets: c.assets });
        // Oracle: rows that are music, CC0-1.0, allowed, and in the block's playlist.
        const legal = (blockId: string) => {
          const inPlaylist = new Set(c.playlist.entries.filter((e) => e.blockId === blockId).map((e) => e.file));
          const strings = new Set<string>();
          for (const r of c.assets) {
            if (r.kind === "music" && r.license === "CC0-1.0" && r.allowed === true && inPlaylist.has(r.file)) {
              strings.add(r.title);
              strings.add(r.artist);
            }
          }
          return strings;
        };
        for (const blockId of BLOCK_IDS) {
          const allowed = legal(blockId);
          for (const m of mentionsFor(catalogTracks(blockId, c.playlist, licenses))) ok(allowed.has(m), () => `${blockId}: ${m} is not a catalog string`);
        }
        for (const item of buildSegmentPlan({ personas, blockConfig, playlist: c.playlist, licenses, seed })) {
          const allowed = legal(item.blockId);
          for (const m of item.allowedMentions) ok(allowed.has(m), () => `${item.segmentId}: ${m} is not a catalog string`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
