// station-template task 5.4 (Req 1.6, 13.2): the placeholder script takes --station <dir> and reads its tone list
// from <station>/content/music/placeholders.json, where the list that used to sit in the script moved.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ROOT } from "../src/test/dj-content";
import { PLACEHOLDERS_FILE, main, parsePlaceholders, render } from "./generate-placeholder-audio.mjs";

/** The root station, which owns today's placeholder tones until task 10 moves it into apps/godwoken-air. */
const STATION = ROOT;
const TONE = { file: "public/audio/music/tone-01.wav", seconds: 1, notes: [440], pulseHz: 0.5, level: 0.2 };

describe("the committed placeholder tones", () => {
  it("render into the committed WAV files byte for byte, and each has a placeholder licence row", () => {
    const parsed = parsePlaceholders(JSON.parse(readFileSync(join(STATION, PLACEHOLDERS_FILE), "utf8")));
    if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
    expect(parsed.specs).toHaveLength(9);
    for (const spec of parsed.specs) expect(render(spec).equals(readFileSync(join(STATION, spec.file))), spec.file).toBe(true);
    const manifest = JSON.parse(readFileSync(join(STATION, "content/licenses.json"), "utf8")) as { assets: { file: string; placeholder?: boolean }[] };
    const placeholderRows = manifest.assets.filter((row) => row.placeholder === true).map((row) => row.file);
    expect(parsed.specs.map((s) => s.file).sort()).toEqual(placeholderRows.sort());
  });
});

describe("generate-placeholder-audio main", () => {
  let station: string;
  let elsewhere: string;
  const writeList = (rows: unknown[]) => {
    mkdirSync(join(station, "content", "music"), { recursive: true });
    writeFileSync(join(station, PLACEHOLDERS_FILE), JSON.stringify({ placeholders: rows }));
  };
  beforeEach(() => {
    station = mkdtempSync(join(tmpdir(), "placeholder-station-"));
    elsewhere = mkdtempSync(join(tmpdir(), "placeholder-cwd-"));
  });
  afterEach(() => {
    rmSync(station, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  });

  it("writes the tones into the station from --station <dir>, --station=<dir> or npm_config_station", () => {
    writeList([TONE]);
    const cases: [string[], Record<string, string>][] = [
      [["--station", station], {}],
      [[`--station=${station}`], {}],
      [[], { npm_config_station: station }],
    ];
    for (const [argv, env] of cases) {
      rmSync(join(station, "public"), { recursive: true, force: true });
      const lines: string[] = [];
      expect(main({ argv, env, cwd: elsewhere, log: (l) => lines.push(l), error: (l) => lines.push(l) })).toBe(0);
      expect(readFileSync(join(station, TONE.file)).equals(render(TONE))).toBe(true);
      expect(lines).toEqual(["public/audio/music/tone-01.wav  1000 ms"]);
    }
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("defaults to the working directory", () => {
    writeList([TONE]);
    expect(main({ argv: [], env: {}, cwd: station, log: () => {} })).toBe(0);
    expect(existsSync(join(station, TONE.file))).toBe(true);
  });

  it("stops on a bad row, names each field, and writes nothing", () => {
    writeList([TONE, { ...TONE, file: "public/audio/../../escape.wav" }, { ...TONE, file: "public/audio/music/tone-02.wav", seconds: 0, notes: [], level: 2 }, TONE]);
    const errors: string[] = [];
    expect(main({ argv: ["--station", station], env: {}, log: () => {}, error: (l) => errors.push(l) })).toBe(1);
    const text = errors.join("\n");
    for (const field of ["placeholders[1].file", "placeholders[2].seconds", "placeholders[2].notes", "placeholders[2].level", "placeholders[3].file"]) expect(text).toContain(field);
    expect(text).toContain("Nothing was written");
    expect(existsSync(join(station, "public"))).toBe(false);
  });

  it("names the missing list and the station folder to pass", () => {
    const errors: string[] = [];
    expect(main({ argv: ["--station", station], env: {}, log: () => {}, error: (l) => errors.push(l) })).toBe(1);
    expect(errors.join("\n")).toContain(join(station, PLACEHOLDERS_FILE));
    expect(errors.join("\n")).toContain("--station <dir>");
  });
});
