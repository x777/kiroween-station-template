// station-template task 9.5 (Req 4.3, 7.1, 7.2): the generation scripts load the station config from the station
// folder (or take one injected into main), validate it, and run the loader's cross-file checks, including the media
// of every licence row, before any provider call or write. A temp copy of the root station stands in for the folder.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StationConfig } from "../src/lib/config/schema";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import type { LlmProvider } from "../src/lib/providers/llm/types";
import { MockMusicProvider } from "../src/lib/providers/music/mock";
import type { MusicProvider } from "../src/lib/providers/music/types";
import { isBlockGrid } from "../src/lib/scheduler/block-grid";
import { ROOT, VOICE_RULES_PATH } from "../src/test/dj-content";
import { legacyStationConfig } from "../src/test/legacy-station";
import { main as djGenerate } from "./dj-generate";
import { main as musicGenerate } from "./music-generate";
import { loadStationConfig, missingMedia, personaSources, readBlockConfig, readStationContent, stationProblems } from "./station-files";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "station-files-"));
  cpSync(join(ROOT, "content"), join(root, "content"), { recursive: true });
  cpSync(join(ROOT, "public", "audio"), join(root, "public", "audio"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const listDir = (dir: string) => readdirSync(dir);

/** An LLM that records each prompt and answers like the mock. */
function spyLlm(): LlmProvider & { prompts: string[] } {
  const mock = new MockLlmProvider();
  const prompts: string[] = [];
  return { name: "mock", network: false, prompts, generate: (p) => (prompts.push(p.contentRules), mock.generate(p)) };
}

/** Providers that fail the test when the script calls them. */
const untouchableLlm: LlmProvider = { name: "mock", network: false, generate: () => Promise.reject(new Error("the LLM was called")) };
const untouchableMusic: MusicProvider = { name: "mock", model: "x", generate: () => Promise.reject(new Error("the music provider was called")) };

describe("loadStationConfig", () => {
  it("finds no config in a folder without station.config.ts", async () => {
    expect(await loadStationConfig(root)).toEqual({ ok: true });
  });

  it("validates an injected config and gives its Field_Path problems", async () => {
    expect(await loadStationConfig(root, legacyStationConfig())).toMatchObject({ ok: true, config: { identity: { name: "Godwoken Air" } } });
    const broken = legacyStationConfig();
    broken.dial.station = 2000;
    expect(await loadStationConfig(root, broken)).toEqual({ ok: false, problems: ["dial.station: 2000 is outside the band [875, 1080]."] });
  });

  it("imports the default export of the station folder's station.config.ts", async () => {
    writeFileSync(join(root, "station.config.ts"), `export default ${JSON.stringify(legacyStationConfig())};\n`);
    const loaded = await loadStationConfig(root);
    expect(loaded.ok).toBe(true);
    expect(loaded.ok && loaded.config).toEqual(legacyStationConfig());
    const broken = legacyStationConfig();
    broken.blocks[0]!.personaId = "nobody";
    // A second folder: a module is imported once per path.
    const other = mkdtempSync(join(tmpdir(), "station-files-broken-"));
    try {
      writeFileSync(join(other, "station.config.ts"), `export default ${JSON.stringify(broken)};\n`);
      expect(await loadStationConfig(other)).toEqual({ ok: false, problems: ['blocks[0].personaId: "nobody" is not defined in personas.'] });
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("names a config module that cannot be loaded or exports no default", async () => {
    writeFileSync(join(root, "station.config.ts"), "export const config = {};\n");
    expect(await loadStationConfig(root)).toEqual({ ok: false, problems: ["station.config.ts: must export the config as default, export default defineStation({ ... })."] });
    const other = mkdtempSync(join(tmpdir(), "station-files-throws-"));
    try {
      writeFileSync(join(other, "station.config.ts"), 'throw new Error("no such station");\nexport default {};\n');
      expect(await loadStationConfig(other)).toEqual({ ok: false, problems: ["station.config.ts: could not be loaded (no such station)."] });
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
});

describe("the station folder's content", () => {
  it("readBlockConfig takes the legacy block-config.json, which a station without a config cannot do without", () => {
    expect(isBlockGrid(readBlockConfig(root, undefined))).toBe(false);
    rmSync(join(root, "content/schedule/block-config.json"));
    expect(() => readBlockConfig(root, undefined)).toThrow(/block-config\.json/);
  });

  it("personaSources merges each persona config with its lines file", async () => {
    const loaded = await loadStationConfig(root, legacyStationConfig());
    if (!loaded.ok || !loaded.config) throw new Error("legacy config invalid");
    const blockConfig = readBlockConfig(root, loaded.config);
    const sources = personaSources(root, loaded.config, blockConfig, listDir);
    expect(sources.map((s) => s.file)).toEqual(["content/personas/evening-host.json", "content/personas/late-night-host.json"]);
    expect(sources.map((s) => (s.load() as { blockId: string }).blockId)).toEqual(["evening", "late-night"]);
    // Without a config, every persona file of the folder is a whole persona, as before the split.
    expect(personaSources(root, undefined, blockConfig, listDir).map((s) => s.file)).toEqual(sources.map((s) => s.file));
  });

  it("a grid station without block-config.json plans with the config's grid", async () => {
    rmSync(join(root, "content/schedule/block-config.json"));
    const loaded = await loadStationConfig(root, legacyStationConfig());
    if (!loaded.ok || !loaded.config) throw new Error("legacy config invalid");
    const grid = readBlockConfig(root, loaded.config);
    expect(isBlockGrid(grid)).toBe(true);
    expect(grid.blocks.map((b) => b.blockId)).toEqual(["evening", "late-night"]);
  });

  it("readStationContent reads what the config names and reports a file that does not parse", async () => {
    const loaded = await loadStationConfig(root, legacyStationConfig());
    if (!loaded.ok || !loaded.config) throw new Error("legacy config invalid");
    const { content, problems } = readStationContent(root, loaded.config);
    expect(problems).toEqual([]);
    expect(Object.keys(content.personaLines)).toEqual(["evening-host", "late-night-host"]);
    expect(content.voiceRules).toBe(read(`content/dj/voice-rules.md`));
    expect(content.blockConfig).toBeDefined();
    writeFileSync(join(root, "content/schedule/playlist.json"), "{ not json");
    expect(readStationContent(root, loaded.config).problems).toEqual([expect.stringMatching(/^content\.playlist: content\/schedule\/playlist\.json is not valid JSON \(/)]);
  });
});

describe("stationProblems", () => {
  const problemsOf = async (config: StationConfig = legacyStationConfig()) => {
    const loaded = await loadStationConfig(root, config);
    if (!loaded.ok || !loaded.config) throw new Error("config invalid");
    return stationProblems(root, loaded.config);
  };

  it("is empty for the root station", async () => {
    expect(await problemsOf()).toEqual([]);
  });

  it("names a persona lines file the config names but the folder lacks", async () => {
    rmSync(join(root, "content/personas/late-night-host.json"));
    expect(await problemsOf()).toEqual([
      'personas[1].linesFile: "personas/late-night-host.json" is missing from the station content (personaLines["late-night-host"]).',
    ]);
  });

  it("names a licence row whose media file is not in public/audio/", async () => {
    rmSync(join(root, "public/audio/idents/placeholder-evening-bed.wav"));
    expect(await problemsOf()).toEqual(["content.licenses.assets[6].file: public/audio/idents/placeholder-evening-bed.wav is missing from the station's public/audio/ folder."]);
  });

  it("names a playlist entry for a block the grid does not have", async () => {
    const playlist = JSON.parse(read("content/schedule/playlist.json")) as { entries: { blockId: string }[] };
    playlist.entries[0]!.blockId = "matinee";
    writeFileSync(join(root, "content/schedule/playlist.json"), JSON.stringify(playlist));
    expect(await problemsOf()).toEqual(['content.playlist.entries[0].blockId: "matinee" is not a block in the grid ("evening", "late-night").']);
  });
});

describe("missingMedia", () => {
  const manifest = (...files: string[]) => ({ version: 1, assets: files.map((file) => ({ file, allowed: true })) });

  it("needs no file for a procedural key and a media file for every other row", () => {
    expect(missingMedia(root, manifest("procedural:st-anne-organ", "public/audio/music/placeholder-evening-01.wav"))).toEqual([]);
    expect(missingMedia(root, manifest("public/audio/music/gone.wav"), () => false)).toEqual([
      "content.licenses.assets[0].file: public/audio/music/gone.wav is missing from the station's public/audio/ folder.",
    ]);
    expect(missingMedia(root, manifest("content/licenses.json", "public/audio/../secret.wav"), () => true)).toEqual([
      'content.licenses.assets[0].file: "content/licenses.json" must name a media file under public/audio/.',
      'content.licenses.assets[1].file: "public/audio/../secret.wav" must name a media file under public/audio/.',
    ]);
    expect(missingMedia(root, { assets: "none" })).toEqual([]);
  });
});

describe("the scripts check the station before any provider call or write", () => {
  it("dj-generate stops on an invalid config with its Field_Path, calls no provider and writes nothing", async () => {
    const before = { manifest: read("content/dj-segments/manifest.json"), report: read("content/dj-segments/generation-report.json") };
    const config = legacyStationConfig();
    config.blocks[1]!.start = "24:00";
    const logs: string[] = [];
    expect(await djGenerate({ root, env: {}, log: (l) => logs.push(l), argv: [], llm: untouchableLlm, config })).toBe(1);
    expect(logs).toEqual(["dj:generate stopped. Nothing was written. Problems:", '  - blocks[1].start: "24:00" is not a valid HH:MM UTC time.']);
    expect({ manifest: read("content/dj-segments/manifest.json"), report: read("content/dj-segments/generation-report.json") }).toEqual(before);
  });

  it("dj-generate stops on a persona that hosts no block", async () => {
    const config = legacyStationConfig();
    config.personas.push({ ...structuredClone(config.personas[0]!), id: "spare-host", displayName: "Spare Host" });
    const logs: string[] = [];
    expect(await djGenerate({ root, env: {}, log: (l) => logs.push(l), argv: [], llm: untouchableLlm, config })).toBe(1);
    expect(logs).toContain('  - content/personas/evening-host.json: persona "spare-host" hosts no block of the schedule; give it a block in blocks[] or remove it from personas[]');
  });

  it("dj-generate stops on a licence row without its media file", async () => {
    rmSync(join(root, "public/audio/music/placeholder-late-night-02.wav"));
    const logs: string[] = [];
    expect(await djGenerate({ root, env: {}, log: (l) => logs.push(l), argv: [], llm: untouchableLlm, config: legacyStationConfig() })).toBe(1);
    expect(logs.join("\n")).toContain("content.licenses.assets[4].file: public/audio/music/placeholder-late-night-02.wav is missing");
  });

  it("music-generate stops on a broken cross-file reference and never reaches a provider", async () => {
    rmSync(join(root, "content/requests/moderation.json"));
    const before = read("content/licenses.json");
    const logs: string[] = [];
    const code = await musicGenerate({ root, env: {}, log: (l) => logs.push(l), argv: ["--evening", "1", "--late-night", "0"], llm: untouchableLlm, music: untouchableMusic, config: legacyStationConfig() });
    expect(code).toBe(1);
    expect(logs).toEqual(["music:generate stopped. Nothing was written. Problems:", '  - requests.moderationFile: "requests/moderation.json" is missing from the station content.']);
    expect(read("content/licenses.json")).toBe(before);
    expect(existsSync(join(root, ".cache"))).toBe(false);
  });
});

describe("the scripts read the station's own voice rules (Req 7.2)", () => {
  it("dj-generate prompts with content/dj/voice-rules.md of the station folder", async () => {
    writeFileSync(join(root, VOICE_RULES_PATH), "# DJ voice rules\nSay the marker phrase quietly.\n");
    const llm = spyLlm();
    expect(await djGenerate({ root, env: {}, log: () => {}, argv: [], llm, config: legacyStationConfig() })).toBe(0);
    expect(llm.prompts.length).toBeGreaterThan(0);
    expect(llm.prompts.every((p) => p.startsWith("# DJ voice rules\nSay the marker phrase quietly."))).toBe(true);
  });

  it("dj-generate stops when the station has no voice rules", async () => {
    rmSync(join(root, VOICE_RULES_PATH));
    const logs: string[] = [];
    expect(await djGenerate({ root, env: {}, log: (l) => logs.push(l), argv: [], llm: untouchableLlm, config: legacyStationConfig() })).toBe(1);
    expect(logs.join("\n")).toContain("content/dj/voice-rules.md: ENOENT");
  });

  it("music-generate briefs with the station's rules and name", async () => {
    const systems: string[] = [];
    const mock = new MockLlmProvider();
    // A completion that always fails: every brief falls back to the template bank after the LLM saw its prompt.
    const llm: LlmProvider = { name: "mock", network: false, generate: (p) => mock.generate(p), complete: async (req) => (systems.push(req.system), { ok: false, code: "llm-error" }) };
    const argv = ["--evening", "1", "--late-night", "0", "--briefs-only"];
    expect(await musicGenerate({ root, env: {}, log: () => {}, argv, llm, music: new MockMusicProvider(), config: legacyStationConfig() })).toBe(0);
    expect(systems.length).toBeGreaterThan(0);
    expect(systems.every((s) => s.startsWith("You name and describe instrumental tracks for Godwoken Air, a fictional radio station."))).toBe(true);
  });
});
