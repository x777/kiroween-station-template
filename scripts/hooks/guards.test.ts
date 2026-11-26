import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkGitignoreKeepsKiro, checkLicenses, isIgnored } from "./guards.mjs";

const cc0Music = {
  file: "public/audio/music/a.mp3",
  kind: "music",
  title: "A",
  license: "CC0-1.0",
  sourceUrl: "https://example.org/a",
  allowed: true,
};

describe("checkLicenses", () => {
  it("passes when every media file has an allowed CC0 row", () => {
    expect(checkLicenses(["public/audio/music/a.mp3"], { assets: [cc0Music] })).toEqual([]);
  });

  it("flags a media file with no manifest row", () => {
    const problems = checkLicenses(["public/audio/music/b.mp3"], { assets: [cc0Music] });
    expect(problems.join("\n")).toContain("public/audio/music/b.mp3: no row");
  });

  it("rejects non-CC0 music", () => {
    const problems = checkLicenses(["public/audio/music/a.mp3"], {
      assets: [{ ...cc0Music, license: "CC-BY-4.0" }],
    });
    expect(problems.join("\n")).toContain("not allowed for kind");
  });

  it("requires a generator for generated DJ audio", () => {
    const problems = checkLicenses(["public/audio/dj/s1.wav"], {
      assets: [{ file: "public/audio/dj/s1.wav", kind: "dj", license: "generated", allowed: true }],
    });
    expect(problems.join("\n")).toContain("generator");
  });

  it("property: any unlisted media file is always reported", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9-]{1,12}$/), (name) => {
        const file = `public/audio/music/${name}-unlisted.ogg`;
        const problems = checkLicenses([file], { assets: [cc0Music] });
        return problems.some((p) => p.startsWith(file));
      }),
    );
  });
});

describe("gitignore .kiro guard", () => {
  it("accepts the project .gitignore patterns", () => {
    const gi = ["node_modules", ".next", ".env", ".env.local", "kiro-logs/", "out", "coverage"].join("\n");
    expect(checkGitignoreKeepsKiro(gi)).toEqual([]);
  });

  it.each([".kiro", ".kiro/", "/.kiro/hooks", ".kiro/**", ".*", "**/steering/"])(
    "flags pattern %s",
    (pattern) => {
      expect(checkGitignoreKeepsKiro(`node_modules\n${pattern}\n`).length).toBeGreaterThan(0);
    },
  );

  it("honours negation (last match wins)", () => {
    expect(isIgnored(".*\n!.kiro\n", ".kiro")).toBe(false);
  });
});
