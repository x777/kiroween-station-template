// Integration test for `npm run dj:generate` against a temp copy of the content (Req 5.1, 5.6, 8.3, 9.5, 12.3).
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import type { LlmProvider } from "../src/lib/providers/llm/types";
import { ROOT } from "../src/test/dj-content";
import { legacyStationConfig } from "../src/test/legacy-station";
import { main as generate, parseArgs, type MainOptions } from "./dj-generate";

// The legacy station's config, injected as the station folder's station.config.ts (station-template task 9.5).
const main = (options: MainOptions) => generate({ config: legacyStationConfig(), ...options });

// The root station's content, from the workspace root rather than process.cwd() (station-template task 5.3).
const REPO = ROOT;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dj-generate-"));
  cpSync(join(REPO, "content"), join(root, "content"), { recursive: true });
  cpSync(join(REPO, "public", "audio"), join(root, "public", "audio"), { recursive: true });
  cpSync(join(REPO, ".kiro", "steering", "dj-voice.md"), join(root, ".kiro", "steering", "dj-voice.md"));
  rmSync(join(root, "content", "dj-segments", "scripts"), { recursive: true, force: true });
  rmSync(join(root, "content", "dj-segments", "generation-report.json"), { force: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const listDj = () => readdirSync(join(root, "public", "audio", "dj")).sort();

describe("dj:generate main", () => {
  it("runs on mock providers with an empty env and writes scripts, report and manifest", async () => {
    const logs: string[] = [];
    const code = await main({ root, env: {}, log: (l) => logs.push(l), argv: [] });
    expect(code).toBe(0);
    const manifest = JSON.parse(read("content/dj-segments/manifest.json")) as { segments: { segmentId: string; assetFile: string }[] };
    const ids = manifest.segments.map((s) => s.segmentId);
    expect(ids).toContain("placeholder-late-night-hand-off-01");
    expect(ids).toContain("evening-host-intro-01");
    expect(ids).toContain("late-night-host-hand-off-01");
    expect(manifest.segments.every((s) => s.assetFile === "")).toBe(true);
    const scripts = readdirSync(join(root, "content", "dj-segments", "scripts"));
    expect(scripts).toContain("evening-host-intro-01.json");
    const report = JSON.parse(read("content/dj-segments/generation-report.json"));
    expect(report.providers).toEqual({ llm: "mock", tts: "mock" });
    expect(logs.some((l) => /with audio, \d+ text-only, \d+ omitted, \d+ failures/.test(l))).toBe(true);
    expect(logs.some((l) => /LLM_PROVIDER is unset/.test(l))).toBe(true);
  });

  it("is byte-identical on a rerun with the same seed", async () => {
    await main({ root, env: {}, log: () => {}, argv: ["--seed", "s1"] });
    const first = read("content/dj-segments/manifest.json");
    await main({ root, env: {}, log: () => {}, argv: ["--seed", "s1"] });
    expect(read("content/dj-segments/manifest.json")).toBe(first);
  });

  it("leaves manifest, licenses and audio unchanged when a provider throws mid-run", async () => {
    const before = { manifest: read("content/dj-segments/manifest.json"), licenses: read("content/licenses.json"), dj: listDj() };
    const mock = new MockLlmProvider();
    let calls = 0;
    const crashing: LlmProvider = {
      name: "mock",
      network: false,
      generate(prompt) {
        if (++calls === 3) throw new Error("provider crashed");
        return mock.generate(prompt);
      },
    };
    await expect(main({ root, env: {}, log: () => {}, argv: [], llm: crashing })).rejects.toThrow("provider crashed");
    expect(read("content/dj-segments/manifest.json")).toBe(before.manifest);
    expect(read("content/licenses.json")).toBe(before.licenses);
    expect(listDj()).toEqual(before.dj);
    expect(existsSync(join(root, "content", "dj-segments", "scripts"))).toBe(false);
  });

  it("stops with exit 1 and writes nothing when a persona is invalid", async () => {
    writeFileSync(join(root, "content", "personas", "late-night-host.json"), JSON.stringify({ personaId: "late-night-host" }));
    const before = read("content/dj-segments/manifest.json");
    const logs: string[] = [];
    expect(await main({ root, env: {}, log: (l) => logs.push(l), argv: [] })).toBe(1);
    expect(read("content/dj-segments/manifest.json")).toBe(before);
    expect(logs.join("\n")).toContain("content/personas/late-night-host.json");
  });

  it("reads --seed with a default", () => {
    expect(parseArgs([])).toEqual({ seed: "godwoken" });
    expect(parseArgs(["--seed", "x"])).toEqual({ seed: "x" });
  });
});
