// Feature: generated-music, Property 3: Every written track is licensed, listed once and placed in its block
import fc from "fast-check";
import { describe, it } from "vitest";
import { checkLicenses } from "../../../scripts/hooks/guards.mjs";
import type { LicenseRow } from "@station/core/lib/licenses/types";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import type { PlaylistEntry } from "@station/core/lib/scheduler/types";
import { generatedFileFor, isGeneratedFile, mergeGeneratedMusic } from "./catalog";
import { HOUSE_BAND } from "./constants";
import type { GeneratedTrack } from "./types";

const BLOCKS = ["evening", "late-night"] as const;

const arbTrack = (i: number, blockId: (typeof BLOCKS)[number], ext: "wav" | "mp3", durationMs: number): GeneratedTrack => ({
  trackId: `gen-${blockId}-${String(i).padStart(2, "0")}`,
  blockId,
  title: `Title ${"abcdefghij"[i % 10]}`,
  mood: "warm",
  tempoBpm: 80,
  instruments: ["piano"],
  source: "template",
  file: generatedFileFor(`gen-${blockId}-${String(i).padStart(2, "0")}`, ext),
  artist: HOUSE_BAND,
  durationMs,
  seed: i,
  generator: "comfyui:minimax-music3",
  caption: "c",
});

const row = (file: string, extra: Partial<LicenseRow> = {}): LicenseRow => ({
  file, kind: "music", title: file, artist: "A", license: "CC0-1.0", sourceUrl: "https://example.org", dateAdded: "2026-11-26", allowed: true, ...extra,
});

const arbCase = fc
  .record({
    old: fc.array(fc.record({ i: fc.integer({ min: 1, max: 6 }), block: fc.constantFrom(...BLOCKS), ext: fc.constantFrom("wav" as const, "mp3" as const) }), { maxLength: 6 }),
    fresh: fc.array(fc.record({ i: fc.integer({ min: 1, max: 6 }), block: fc.constantFrom(...BLOCKS), ext: fc.constantFrom("wav" as const, "mp3" as const), ms: fc.integer({ min: 20_000, max: 300_000 }) }), { maxLength: 6 }),
    placeholders: fc.subarray([...BLOCKS]),
    replace: fc.boolean(),
  })
  .map((g) => {
    const dedupe = <T extends { i: number; block: string }>(xs: T[]) => [...new Map(xs.map((x) => [`${x.block}-${x.i}`, x])).values()];
    const oldTracks = dedupe(g.old).map((o) => arbTrack(o.i, o.block, o.ext, 60_000));
    const produced = dedupe(g.fresh).map((f) => arbTrack(f.i, f.block, f.ext, f.ms));
    const assets: LicenseRow[] = [row("public/audio/idents/keep.wav", { kind: "ident", license: "generated", generator: "x", placeholder: true })];
    const entries: PlaylistEntry[] = [];
    for (const t of oldTracks) {
      assets.push(row(t.file, { generator: t.generator }));
      entries.push({ file: t.file, blockId: t.blockId, durationMs: t.durationMs });
    }
    for (const b of g.placeholders) {
      const file = `public/audio/music/placeholder-${b}.wav`;
      assets.push(row(file, { placeholder: true }));
      entries.push({ file, blockId: b, durationMs: 30_000 });
    }
    assets.push(row("public/audio/music/human-cc0.mp3"));
    entries.push({ file: "public/audio/music/human-cc0.mp3", blockId: "evening", durationMs: 200_000 });
    return { g, oldTracks, produced, licenses: { version: 1, assets }, playlist: { entries } };
  });

describe("mergeGeneratedMusic", () => {
  it("Property 3: produced tracks have one CC0 row and one playlist entry; nothing else is lost", () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        const out = mergeGeneratedMusic({
          licenses: c.licenses,
          playlist: c.playlist,
          catalog: { version: 1, tracks: c.oldTracks },
          produced: c.produced,
          today: "2026-12-02",
          replacePlaceholders: c.g.replace,
        });
        const producedIds = new Set(c.produced.map((t) => t.trackId));
        for (const t of c.produced) {
          const rows = out.licenses.assets.filter((r) => r.file === t.file);
          ok(rows.length === 1, () => `${t.file}: ${rows.length} licence rows`);
          const r = rows[0]!;
          ok(r.kind === "music" && r.license === "CC0-1.0" && r.allowed === true && !!r.sourceUrl && r.generator === t.generator, () => `${t.file}: bad row`);
          ok(r.title === t.title && r.artist === HOUSE_BAND, () => `${t.file}: title or artist differ`);
          const entries = out.playlist.entries.filter((e) => e.file === t.file);
          ok(entries.length === 1 && entries[0]!.blockId === t.blockId && entries[0]!.durationMs === t.durationMs, () => `${t.file}: bad playlist entry`);
        }
        // Earlier renders of produced ids with another file name are deleted; nothing outside the run is.
        for (const f of out.removeFiles) {
          const replaced = c.oldTracks.some((t) => t.file === f && producedIds.has(t.trackId));
          const placeholder = c.g.replace && f.includes("/placeholder-");
          ok(replaced || placeholder, () => `${f} removed without reason`);
          ok(!out.licenses.assets.some((r) => r.file === f) && !out.playlist.entries.some((e) => e.file === f), () => `${f} removed but still listed`);
        }
        for (const t of c.oldTracks.filter((t) => !producedIds.has(t.trackId))) {
          ok(out.catalog.tracks.some((x) => x.file === t.file), () => `${t.file} vanished from the catalog`);
          ok(out.playlist.entries.some((e) => e.file === t.file), () => `${t.file} vanished from the playlist`);
        }
        ok(out.licenses.assets.some((r) => r.file === "public/audio/music/human-cc0.mp3"), "a hand-added track was removed");
        ok(out.licenses.assets.some((r) => r.file === "public/audio/idents/keep.wav"), "placeholder idents are never removed");
        if (!c.g.replace) ok(out.removeFiles.every(isGeneratedFile), "placeholders removed without the flag");
        // Placeholders only go when their block has generated music.
        const blocksWithMusic = new Set(out.catalog.tracks.map((t) => t.blockId));
        for (const b of c.g.placeholders) {
          const gone = out.removeFiles.includes(`public/audio/music/placeholder-${b}.wav`);
          ok(gone === (c.g.replace && blocksWithMusic.has(b)), () => `placeholder of ${b}: removed=${gone}`);
        }
        // The licence guard accepts every listed music file.
        const files = out.playlist.entries.map((e) => e.file);
        ok(checkLicenses(files, out.licenses).length === 0, () => checkLicenses(files, out.licenses).join("; "));
        ok(new Set(out.catalog.tracks.map((t) => t.trackId)).size === out.catalog.tracks.length, "duplicate track ids");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
