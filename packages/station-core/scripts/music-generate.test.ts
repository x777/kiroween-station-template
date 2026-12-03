// Integration test for `npm run music:generate` against a temp copy of the content (generated-music Req 3, 5).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import { MockMusicProvider } from "../src/lib/providers/music/mock";
import type { MusicProvider } from "../src/lib/providers/music/types";
import { ROOT } from "../src/test/dj-content";
import { checkLicenses } from "../../../scripts/hooks/guards.mjs";
import { legacyStationConfig } from "../src/test/legacy-station";
import { main, parseMusicArgs } from "./music-generate";

// The root station's content, from the workspace root rather than process.cwd() (station-template task 5.3).
const REPO = ROOT;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "music-generate-"));
  cpSync(join(REPO, "content"), join(root, "content"), { recursive: true });
  cpSync(join(REPO, "public", "audio"), join(root, "public", "audio"), { recursive: true });
  mkdirSync(join(root, ".kiro", "steering"), { recursive: true });
  cpSync(join(REPO, ".kiro", "steering", "dj-voice.md"), join(root, ".kiro", "steering", "dj-voice.md"));
  rmSync(join(root, "content", "music"), { recursive: true, force: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const json = <T = Record<string, unknown>>(rel: string) => JSON.parse(read(rel)) as T;
const mediaFiles = () => {
  const walk = (d: string): string[] => readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  return walk("public/audio").filter((f) => /\.(wav|mp3)$/.test(f));
};
const counting = (inner: MusicProvider) => {
  const calls = { n: 0 };
  const p: MusicProvider = { name: inner.name, model: inner.model, generate: (r, s) => (calls.n++, inner.generate(r, s)) };
  return { p, calls };
};
const run = (argv: string[], music: MusicProvider = new MockMusicProvider(), logs: string[] = []) =>
  main({ root, env: {}, log: (l) => logs.push(l), argv, llm: new MockLlmProvider(), music, today: "2026-12-02", config: legacyStationConfig() });

describe("music:generate main", () => {
  it("parses arguments with bounds and defaults", () => {
    expect(parseMusicArgs([])).toMatchObject({ counts: { evening: 8, "late-night": 6 }, seconds: 90, seed: "godwoken", briefsOnly: false });
    expect(parseMusicArgs(["--evening", "3", "--late-night", "99", "--seconds", "5", "--briefs-only"])).toMatchObject({ counts: { evening: 3, "late-night": 40 }, seconds: 30, briefsOnly: true });
    expect(parseMusicArgs(["--evening=4", "--seed=abc"])).toMatchObject({ counts: { evening: 4 }, seed: "abc" });
    // PowerShell + npm: flags arrive as npm_config_* and values only survive in the --name=value form.
    expect(parseMusicArgs(["3"], { npm_config_evening: "5", npm_config_briefs_only: "true", npm_config_late_night: "true" })).toMatchObject({
      counts: { evening: 5, "late-night": 6 },
      briefsOnly: true,
    });
  });

  it("writes audio, licence rows, playlist entries, the catalog and a report; the licence guard passes", async () => {
    const logs: string[] = [];
    expect(await run(["--evening", "2", "--late-night", "1", "--seconds", "30"], new MockMusicProvider(), logs)).toBe(0);
    for (const id of ["gen-evening-01", "gen-evening-02", "gen-late-night-01"]) expect(existsSync(join(root, `public/audio/music/${id}.wav`))).toBe(true);
    const licenses = json<{ version: number; assets: { file: string; kind: string; license: string; allowed: boolean; generator?: string; title: string }[] }>("content/licenses.json");
    const gen = licenses.assets.filter((r) => r.file.includes("/gen-"));
    expect(gen).toHaveLength(3);
    expect(gen.every((r) => r.license === "CC0-1.0" && r.generator === "mock:chords")).toBe(true);
    const playlist = json<{ entries: { file: string; blockId: string; durationMs: number }[] }>("content/schedule/playlist.json");
    expect(playlist.entries.filter((e) => e.file.includes("/gen-")).map((e) => e.blockId)).toEqual(["evening", "evening", "late-night"]);
    expect(playlist.entries.find((e) => e.file.endsWith("gen-evening-01.wav"))!.durationMs).toBe(30_000);
    expect(json<{ tracks: unknown[] }>("content/music/tracks.json").tracks).toHaveLength(3);
    expect(json<{ counts: { written: number } }>("content/music/generation-report.json").counts.written).toBe(3);
    expect(checkLicenses(mediaFiles(), licenses)).toEqual([]);
    expect(logs.some((l) => l.includes("npm run dj:generate"))).toBe(true);
  });

  it("resumes from the cache without rendering again", async () => {
    expect(await run(["--evening", "1", "--late-night", "1", "--seconds", "30"])).toBe(0);
    const first = read("content/music/tracks.json");
    const c = counting(new MockMusicProvider());
    expect(await run(["--evening", "1", "--late-night", "1", "--seconds", "30"], c.p)).toBe(0);
    expect(c.calls.n).toBe(0);
    expect(read("content/music/tracks.json")).toBe(first);
  });

  it("--briefs-only saves briefs and leaves content alone", async () => {
    const before = read("content/licenses.json");
    const c = counting(new MockMusicProvider());
    expect(await run(["--evening", "2", "--late-night", "0", "--briefs-only"], c.p)).toBe(0);
    expect(c.calls.n).toBe(0);
    expect(read("content/licenses.json")).toBe(before);
    expect(json<{ briefs: unknown[] }>(".cache/music/briefs.json").briefs).toHaveLength(2);
  });

  it("--replace-placeholders removes placeholder music of blocks that got tracks, never idents", async () => {
    expect(await run(["--evening", "1", "--late-night", "1", "--seconds", "30", "--replace-placeholders"])).toBe(0);
    const licenses = json<{ assets: { file: string; kind: string; license: string; allowed: boolean; placeholder?: boolean }[] }>("content/licenses.json");
    expect(licenses.assets.some((r) => r.kind === "music" && r.placeholder)).toBe(false);
    expect(licenses.assets.filter((r) => r.kind === "ident" && r.placeholder).length).toBeGreaterThan(0);
    expect(existsSync(join(root, "public/audio/music/placeholder-evening-01.wav"))).toBe(false);
    expect(checkLicenses(mediaFiles(), licenses)).toEqual([]);
  });

  it("exits 1 and keeps the content when every render fails", async () => {
    const before = { licenses: read("content/licenses.json"), playlist: read("content/schedule/playlist.json") };
    const failing: MusicProvider = { name: "mock", model: "x", generate: async () => ({ ok: false, code: "music-error", detail: "down" }) };
    expect(await run(["--evening", "1", "--late-night", "0", "--seconds", "30"], failing)).toBe(1);
    expect(JSON.parse(read("content/licenses.json"))).toEqual(JSON.parse(before.licenses));
    expect(JSON.parse(read("content/schedule/playlist.json"))).toEqual(JSON.parse(before.playlist));
  });
});
