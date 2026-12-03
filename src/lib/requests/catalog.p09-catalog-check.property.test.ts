import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { isRequestable, requestableTracks } from "./catalog";
import { arbCatalogCase } from "./testing/arbitraries";

describe("catalog check", () => {
  // Feature: listener-requests, Property 9: Catalog check
  it("Property 9: accepts a file iff it is an allowed CC0 music row present in some block's playlist", () => {
    fc.assert(
      fc.property(arbCatalogCase, ({ playlist, assets, files }) => {
        const licenses = indexManifest({ version: 1, assets });
        const listed = requestableTracks(playlist, licenses).map((t) => t.file);
        for (const file of files) {
          const row = assets.find((a) => a.file === file);
          const expected =
            !!row && row.allowed === true && row.kind === "music" && row.license === "CC0-1.0" && playlist.entries.some((e) => e.file === file);
          ok(isRequestable(file, playlist, licenses) === expected, () => `${file}: expected ${expected}`);
          ok(listed.includes(file) === expected, () => `${file}: listing disagrees`);
        }
        ok(new Set(listed).size === listed.length, "listing has duplicates");
        ok(listed.every((f, i) => i === 0 || listed[i - 1]! < f), "listing not sorted by file");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
