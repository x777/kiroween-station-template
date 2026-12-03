// station-template task 13.9 (Req 10.3, 10.4, 10.5, 10.9 to 10.11): generate:music on the generated tier, with a fake
// ComfyUI process port, against a temp copy of the legacy station. No process starts and nothing reaches the network.
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StationConfig } from "../src/lib/config/schema";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import { MockMusicProvider } from "../src/lib/providers/music/mock";
import type { MusicProvider } from "../src/lib/providers/music/types";
import { ROOT } from "../src/test/dj-content";
import { legacyStationConfig } from "../src/test/legacy-station";
import type { ComfyProcessPort } from "./comfy-process";
import { main } from "./music-generate";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "music-comfy-"));
  for (const dir of ["content", "public"]) cpSync(join(ROOT, dir), join(root, dir), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Every file of the station but its cache, with its bytes. */
const station = () =>
  ["content", "public"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => [join(e.parentPath, e.name), readFileSync(join(e.parentPath, e.name)).toString("base64")]),
  );

function generatedStation(installPath: string, url = "http://127.0.0.1:9001"): StationConfig {
  const config = legacyStationConfig();
  return { ...config, music: { ...config.music, tier: "generated", comfyui: { url, installPath } } };
}

async function run(config: StationConfig, options: { argv?: string[]; env?: Record<string, string>; reachable?: boolean[] } = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const answers = options.reachable ?? [false];
  let probes = 0;
  const port: ComfyProcessPort = {
    probe: async (url) => (calls.push(`probe ${url}`), answers[Math.min(probes++, answers.length - 1)]!),
    detect: async (path) => (calls.push(`detect ${path}`), { kind: "main-py", root: path, python: "python" }),
    start: async (_install, portNumber, logFile) => (calls.push(`start ${portNumber} ${logFile}`), { kind: "child", pid: 7 }),
    stop: async () => void calls.push("stop"),
  };
  const code = await main({
    root,
    env: options.env ?? {},
    log: (line) => logs.push(line),
    argv: options.argv ?? ["--evening=1", "--late-night=0", "--seconds=30"],
    llm: new MockLlmProvider(),
    config,
    today: "2026-12-03",
    comfy: { port, sleep: async () => {}, onInterrupt: () => () => {} },
  });
  return { code, calls, logs: logs.join("\n") };
}

describe("generate:music on the generated tier", () => {
  it("renders on the mock, with a hint, when no ComfyUI answers and none is configured", async () => {
    const r = await run(generatedStation(""));
    expect(r.code).toBe(0);
    expect(r.calls).toEqual(["probe http://127.0.0.1:9001"]);
    expect(r.logs).toMatch(/Warning: no ComfyUI answers at http:\/\/127\.0\.0\.1:9001/);
    expect(readFileSync(join(root, "content/licenses.json"), "utf8")).toContain("mock:chords");
  });

  it("starts the configured ComfyUI, and stops it without a change to the station when it lacks the model", async () => {
    const before = station();
    const r = await run(generatedStation("/opt/ComfyUI"), { reachable: [false, true] });
    expect(r.code).toBe(1);
    expect(r.calls.map((c) => c.split(" ")[0])).toEqual(["probe", "detect", "start", "probe", "stop"]);
    expect(r.calls[2]).toBe(`start 9001 ${join(root, ".cache", "music", "comfyui.log")}`);
    expect(r.logs).toContain("npm run music:setup");
    expect(station()).toEqual(before);
  });

  it.each([
    ["overrides music.comfyui.installPath", "/opt/ComfyUI", "/env/ComfyUI", "/env/ComfyUI"],
    ["is enough when the config names none", "", "/env/ComfyUI", "/env/ComfyUI"],
    ["leaves the config's path in place when it is empty", "/opt/ComfyUI", " ", "/opt/ComfyUI"],
  ])("COMFYUI_INSTALL_PATH %s", async (_name, installPath, fromEnv, used) => {
    const r = await run(generatedStation(installPath), { env: { COMFYUI_INSTALL_PATH: fromEnv }, reachable: [false, true] });
    expect(r.calls).toContain(`detect ${used}`);
  });

  it("never replaces a track that ComfyUI rendered with the mock's test chords", async () => {
    const real: MusicProvider = { name: "comfyui", model: "minimax-music3", generate: (request) => new MockMusicProvider().generate(request) };
    const options = { root, env: {}, log: () => {}, llm: new MockLlmProvider(), config: generatedStation("") };
    expect(await main({ ...options, argv: ["--evening=1", "--late-night=0", "--seconds=30"], music: real })).toBe(0);
    const tracks = () => (JSON.parse(readFileSync(join(root, "content/music/tracks.json"), "utf8")) as { tracks: { trackId: string; generator: string }[] }).tracks;
    const rendered = tracks().find((t) => t.trackId === "gen-evening-01");
    expect(rendered?.generator).toBe("comfyui:minimax-music3");

    const noComfyUi: Record<string, string>[] = [{}, { COMFYUI_HOST: "http://192.168.1.4:8188" }];
    for (const env of noComfyUi) {
      expect((await run(generatedStation(""), { env })).code).toBe(0);
      expect(tracks().find((t) => t.trackId === "gen-evening-01")).toEqual(rendered);
    }
    // A track that is still missing does get the mock.
    expect((await run(generatedStation(""), { argv: ["--evening=2", "--late-night=0", "--seconds=30"] })).code).toBe(0);
    expect(tracks().map((t) => t.generator)).toEqual(expect.arrayContaining(["comfyui:minimax-music3", "mock:chords"]));
  });

  it("leaves a ComfyUI that already runs alone", async () => {
    expect((await run(generatedStation("/opt/ComfyUI"), { reachable: [true] })).calls).toEqual(["probe http://127.0.0.1:9001"]);
  });

  it.each([
    ["only the briefs are asked for", { argv: ["--evening=1", "--briefs-only"] }],
    ["MUSIC_PROVIDER=mock", { env: { MUSIC_PROVIDER: "mock" } }],
    ["COMFYUI_HOST is not on this machine", { env: { COMFYUI_HOST: "http://192.168.1.4:8188" } }],
  ])("never looks for ComfyUI when %s", async (_name, options) => {
    const r = await run(generatedStation("/opt/ComfyUI"), options);
    expect(r).toMatchObject({ code: 0, calls: [] });
  });
});
