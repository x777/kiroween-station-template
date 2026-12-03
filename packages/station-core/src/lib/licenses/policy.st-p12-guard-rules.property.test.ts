// Feature: station-template, Property 12: Licence guard rules
// For all manifests and media lists, the License_Guard fails if and only if a media file lacks an allowed row, a music row
// carries a licence outside the allowed set, a PDM-1.0 row lacks a sourceUrl or a verification note, or a generated row
// claims CC0-1.0 while the named model's CC0 check is unrecorded. The runtime index approves exactly the rows the guard
// accepts. Validates: Requirements 12.1, 12.3.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkLicenses } from "../../../../../scripts/hooks/guards.mjs";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { indexManifest } from "./index-manifest";
import { LICENCE_POLICY } from "./policy";
import type { LicenseKind, LicenseRow } from "./types";

const MINIMAX = "comfyui:minimax-music3";
const MODEL_LICENCE = "LicenseRef-MiniMax-Music3-Community";
const maybe = (text: string) => fc.constantFrom<string | undefined>(text, text, text, "", undefined);

const arbRow = fc.record({
  kind: fc.constantFrom<LicenseKind>("music", "music", "music", "dj", "ident", "sfx", "bed"),
  license: fc.constantFrom("CC0-1.0", "CC0-1.0", "PDM-1.0", "generated", MODEL_LICENCE, "CC-BY-4.0"),
  allowed: fc.constantFrom(true, true, true, false),
  sourceUrl: maybe("https://example.org/licence"),
  verification: maybe("Checked 2026-12-01 by the owner."),
  generator: fc.constantFrom<string | undefined>(undefined, undefined, MINIMAX, "mock:chords", "piper:voice"),
});
type Spec = typeof arbRow extends fc.Arbitrary<infer T> ? T : never;

const arbCase = fc.record({ rows: fc.array(arbRow, { maxLength: 5 }), unlisted: fc.array(fc.nat(9), { maxLength: 1 }) });

/** The rules of the design's licence table, written out again: whether an allowed row passes. */
function passes(r: Spec): boolean {
  const sourced = r.sourceUrl === "https://example.org/licence";
  if (r.kind === "music") {
    if (r.license === "CC0-1.0") return sourced && r.generator !== MINIMAX;
    if (r.license === "PDM-1.0") return sourced && r.verification !== undefined && r.verification !== "";
    return r.license === MODEL_LICENCE && r.generator === MINIMAX;
  }
  if (r.license === "CC0-1.0") return sourced && r.generator !== MINIMAX;
  return r.license === "generated" && r.generator !== undefined;
}

describe("the licence policy", () => {
  it("Property 12: the guard fails exactly on the rows and files the policy forbids, and the runtime agrees", () => {
    const seen = { pass: 0, fail: 0 };
    fc.assert(
      fc.property(arbCase, ({ rows, unlisted }) => {
        const assets = rows.map((r, i) => ({ file: `public/audio/x/${i}.wav`, title: `T${i}`, artist: "A", dateAdded: "2026-12-01", ...r }) as LicenseRow);
        const media = [...assets.map((a) => a.file), ...unlisted.map((n) => `public/audio/x/unlisted-${n}.wav`)];
        const problems = checkLicenses(media, { assets }, LICENCE_POLICY);
        const expected = unlisted.length > 0 || rows.some((r) => !r.allowed || !passes(r));
        ok(problems.length > 0 === expected, () => `${expected ? "missed" : "reported"}: ${JSON.stringify(rows)} ${problems.join("; ")}`);
        seen[expected ? "fail" : "pass"]++;

        const index = indexManifest({ version: 1, assets }, LICENCE_POLICY);
        rows.forEach((r, i) => ok(index.isApproved(assets[i]!.file, r.kind) === (r.allowed && passes(r)), () => `the index disagrees on ${JSON.stringify(r)}`));
        for (const n of unlisted) ok(!index.isApproved(`public/audio/x/unlisted-${n}.wav`, "music"), "an unlisted file is approved");
      }),
      { numRuns: NUM_RUNS * 5 },
    );
    expect(Math.min(seen.pass, seen.fail)).toBeGreaterThan(0);
  });
});
