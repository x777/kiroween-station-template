import { describe, expect, it } from "vitest";
import type { LicenseRow } from "../licenses/types";
import { mergeLicenses, mergeManifest } from "./merge";
import type { DjSegmentRow } from "./types";

const row = (segmentId: string, text = "t", assetFile = ""): DjSegmentRow => ({
  segmentId,
  personaId: "evening-host",
  kind: "intro",
  assetFile,
  text,
  durationMs: 9000,
  blockId: "evening",
});
const lic = (file: string, dateAdded = "2026-11-01"): LicenseRow => ({
  file,
  kind: "dj",
  title: "x",
  artist: "Godwoken Air",
  license: "generated",
  generator: "piper:v",
  sourceUrl: "https://example.org",
  dateAdded,
  allowed: true,
});

describe("mergeManifest (Req 5.5, 9.6)", () => {
  it("replaces planned rows by id in place and keeps foreign rows", () => {
    const existing = { segments: [row("placeholder-1", "keep"), row("a-01", "old"), row("a-02", "dropped")] };
    const out = mergeManifest(existing, new Set(["a-01", "a-02", "a-03"]), [row("a-01", "new"), row("a-03", "added")]);
    expect(out.segments.map((r) => [r.segmentId, r.text])).toEqual([
      ["placeholder-1", "keep"],
      ["a-01", "new"],
      ["a-03", "added"],
    ]);
  });
});

describe("mergeLicenses (Req 9.3, 9.4)", () => {
  it("keeps dateAdded of an existing row for the same file", () => {
    const out = mergeLicenses({ version: 1, assets: [lic("public/audio/dj/a.wav", "2026-11-01")] }, [lic("public/audio/dj/a.wav", "2026-11-26")], new Set());
    expect(out.assets).toHaveLength(1);
    expect(out.assets[0]!.dateAdded).toBe("2026-11-01");
  });

  it("removes license rows for dropped audio and keeps the rest", () => {
    const out = mergeLicenses(
      { version: 1, assets: [lic("public/audio/music/m.wav"), lic("public/audio/dj/old.wav")] },
      [lic("public/audio/dj/new.mp3", "2026-11-26")],
      new Set(["public/audio/dj/old.wav"]),
    );
    expect(out.assets.map((r) => r.file)).toEqual(["public/audio/music/m.wav", "public/audio/dj/new.mp3"]);
  });
});
