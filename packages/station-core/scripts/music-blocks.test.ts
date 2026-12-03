// station-template task 9.9 (Req 2.1, 3.7): music-generate plans the blocks of music.briefs, one count flag per block
// (argv or npm_config_*, default music.briefs.<block>.count, else the core default), and needs the station config,
// because the briefs and the house band have no core default.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { legacyStationConfig } from "../src/test/legacy-station";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import { MockMusicProvider } from "../src/lib/providers/music/mock";
import { main, musicBlocksOf, parseMusicArgs } from "./music-generate";

const grid = [
  { id: "morning-hymnal", count: 4 },
  { id: "the-vigil", count: 8 },
];

describe("music-generate count flags", () => {
  it("read one flag per block, in argv or npm_config_* form", () => {
    expect(parseMusicArgs([], {}, grid).counts).toEqual({ "morning-hymnal": 4, "the-vigil": 8 });
    expect(parseMusicArgs(["--morning-hymnal", "2", "--the-vigil=99"], {}, grid).counts).toEqual({ "morning-hymnal": 2, "the-vigil": 40 });
    expect(parseMusicArgs([], { npm_config_morning_hymnal: "1", npm_config_the_vigil: "true" }, grid).counts).toEqual({ "morning-hymnal": 1, "the-vigil": 8 });
    // Without a block list the flags are the legacy evening and late-night ones.
    expect(parseMusicArgs([]).counts).toEqual({ evening: 8, "late-night": 6 });
  });

  it("take the blocks of music.briefs in config order, each with its brief's count or the core default", () => {
    const config = legacyStationConfig();
    expect(musicBlocksOf(config)).toEqual([
      { id: "evening", count: 8 },
      { id: "late-night", count: 6 },
    ]);
    config.music.briefs = { "the-vigil": { ...config.music.briefs["late-night"]!, count: 3 }, "morning-hymnal": { ...config.music.briefs.evening! } };
    delete config.music.briefs["morning-hymnal"]!.count;
    expect(musicBlocksOf(config)).toEqual([
      { id: "the-vigil", count: 3 },
      { id: "morning-hymnal", count: 8 },
    ]);
  });
});

describe("music-generate without a station config", () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it("stops before any provider call and writes nothing", async () => {
    root = mkdtempSync(join(tmpdir(), "music-no-config-"));
    const logs: string[] = [];
    const music = new MockMusicProvider();
    expect(await main({ root, env: {}, log: (l) => logs.push(l), argv: [], llm: new MockLlmProvider(), music })).toBe(1);
    expect(logs[0]).toBe("music:generate stopped. Nothing was written. Problems:");
    expect(logs[1]).toMatch(/^ {2}- station\.config\.ts: music:generate needs the station config for music\.briefs and music\.houseBand/);
    expect(readdirSync(root)).toEqual([]);
  });
});
