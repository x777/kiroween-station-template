import { describe, expect, it } from "vitest";
import { indexManifest } from "./index-manifest";
import type { LicenseRow } from "./types";

const base: LicenseRow = {
  file: "public/audio/music/a.mp3",
  kind: "music",
  title: "A",
  artist: "Artist A",
  license: "CC0-1.0",
  sourceUrl: "https://example.org/a",
  dateAdded: "2026-11-26",
  allowed: true,
};

const index = (assets: LicenseRow[]) => indexManifest({ version: 1, assets });

describe("indexManifest", () => {
  it("approves allowed CC0 music and exposes title/artist", () => {
    const idx = index([base]);
    expect(idx.isApproved(base.file, "music")).toBe(true);
    expect(idx.title(base.file)).toBe("A");
    expect(idx.artist(base.file)).toBe("Artist A");
  });

  it("rejects a file with no row", () => {
    expect(index([base]).isApproved("public/audio/music/missing.mp3", "music")).toBe(false);
  });

  it("rejects allowed: false", () => {
    expect(index([{ ...base, allowed: false }]).isApproved(base.file, "music")).toBe(false);
  });

  it("rejects generated or CC-BY music", () => {
    expect(index([{ ...base, license: "generated", generator: "x" }]).isApproved(base.file, "music")).toBe(false);
    expect(index([{ ...base, license: "CC-BY-4.0" }]).isApproved(base.file, "music")).toBe(false);
  });

  it("accepts a generated ident that names its generator", () => {
    const ident: LicenseRow = { ...base, file: "public/audio/idents/i.wav", kind: "ident", license: "generated", generator: "tone" };
    expect(index([ident]).isApproved(ident.file, "ident")).toBe(true);
    expect(index([{ ...ident, generator: undefined }]).isApproved(ident.file, "ident")).toBe(false);
  });

  it("rejects a kind mismatch", () => {
    expect(index([base]).isApproved(base.file, "ident")).toBe(false);
  });

  it("normalises backslashes and ./ prefixes", () => {
    expect(index([base]).isApproved("./public\\audio\\music\\a.mp3", "music")).toBe(true);
  });
});
