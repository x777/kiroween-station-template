// Feature: ai-dj-tts, Property 27: Requests for tracks outside the catalog are refused
import fc from "fast-check";
import { describe, it } from "vitest";
import type { LicenseRow } from "../licenses/types";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, insideLate, ok } from "../scheduler/testing/helpers";
import { composeRequestRead } from "./request-read";
import { requestFor, testRules } from "./testing/arbitraries";
import { TRACKS, arbRequestCase } from "./testing/request-cases";

const rules = testRules();
type Breakage = "no-row" | "non-cc0" | "disallowed" | "not-music" | "other-block" | "not-in-playlist";

const arbCase = arbRequestCase.chain((c) =>
  fc.record({ c: fc.constant(c), breakage: fc.constantFrom<Breakage>("no-row", "non-cc0", "disallowed", "not-music", "other-block", "not-in-playlist") }),
);

describe("composeRequestRead", () => {
  it("Property 27: tracks that are not Catalog_Tracks of the block on air give track-not-in-catalog", () => {
    fc.assert(
      fc.property(arbCase, fc.context(), ({ c, breakage }, ctx) => {
        const onAir = insideLate(c.slotStartMs, c.blockConfig) ? "late-night" : "evening";
        const other = onAir === "late-night" ? "evening" : "late-night";
        let file: string = TRACKS[onAir];
        let assets: LicenseRow[] = c.assets;
        let playlist = c.playlist;
        const edit = (f: (r: LicenseRow) => LicenseRow) => (assets = c.assets.map((r) => (r.file === file ? f(r) : r)));
        if (breakage === "no-row") assets = c.assets.filter((r) => r.file !== file);
        if (breakage === "non-cc0") edit((r) => ({ ...r, license: "CC-BY-4.0" }));
        if (breakage === "disallowed") edit((r) => ({ ...r, allowed: false }));
        if (breakage === "not-music") edit((r) => ({ ...r, kind: "ident" }));
        if (breakage === "other-block") file = TRACKS[other];
        if (breakage === "not-in-playlist") playlist = { entries: c.playlist.entries.filter((e) => e.file !== file) };
        ctx.log(`${breakage} ${file}`);
        const request = fc.sample(requestFor(file), { numRuns: 1, seed: c.slotStartMs })[0]!;
        const r = composeRequestRead({ request, slotStartMs: c.slotStartMs, personas: c.personas, blockConfig: c.blockConfig, playlist, licenses: indexManifest({ version: 1, assets }), rules });
        ok(!r.ok && r.error === "track-not-in-catalog", () => `got ${JSON.stringify(r)}`);
        ok(!("read" in r), "returned text");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
