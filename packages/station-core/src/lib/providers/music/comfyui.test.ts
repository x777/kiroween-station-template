import { describe, expect, it } from "vitest";
import { MINIMAX_FILES, ComfyUiMusicProvider, minimaxGraph, type HttpLike } from "./comfyui";
import { createMusicProvider } from "./factory";
import { MockMusicProvider, mockMusicWav } from "./mock";

const req = { caption: "Global Metadata: calm.", lyrics: "[Intro]\n[Instrumental]\n[Outro]", durationSec: 60, seed: 42 };
const signal = () => new AbortController().signal;
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);

type Call = { url: string; method: string; body?: unknown };
function fakeServer(script: { promptStatus?: number; history: unknown[]; viewOk?: boolean; objectInfo?: Record<string, unknown> }) {
  const calls: Call[] = [];
  let polls = 0;
  const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });
  const http: HttpLike = async (url, init) => {
    calls.push({ url, method: init.method, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
    const path = url.replace("http://127.0.0.1:8188", "");
    if (path === "/prompt") return json(script.promptStatus ?? 200, script.promptStatus && script.promptStatus >= 400 ? { error: { message: "bad node" } } : { prompt_id: "p1" });
    if (path.startsWith("/history/")) return json(200, script.history[Math.min(polls++, script.history.length - 1)]);
    if (path.startsWith("/view?")) return { ok: script.viewOk !== false, status: script.viewOk === false ? 404 : 200, json: async () => ({}), arrayBuffer: async () => MP3.buffer.slice(0) };
    if (path.startsWith("/object_info/")) return json(200, script.objectInfo?.[path.slice("/object_info/".length)] ?? {});
    if (path === "/interrupt") return json(200, {});
    return json(404, {});
  };
  return { http, calls };
}
const done = { p1: { status: { status_str: "success", completed: true }, outputs: { out: { audio: [{ filename: "42_00001_.mp3", subfolder: "godwoken-air", type: "output" }] } } } };

describe("ComfyUiMusicProvider (generated-music Req 2.1 to 2.5)", () => {
  it("submits the MiniMax-Music3 graph, polls history and downloads the MP3", async () => {
    const s = fakeServer({ history: [{}, {}, done] });
    const p = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188", pollMs: 1 }, { http: s.http, sleep: async () => {} });
    const r = await p.generate(req, signal());
    expect(r).toEqual({ ok: true, bytes: MP3 });
    const post = s.calls[0]!;
    expect(post).toMatchObject({ url: "http://127.0.0.1:8188/prompt", method: "POST" });
    const graph = (post.body as { prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }> }).prompt;
    expect(graph.enc!.inputs).toMatchObject({ caption: req.caption, lyrics: req.lyrics, seed: 42, max_duration: 60 });
    expect(graph.unet!.inputs.unet_name).toBe(MINIMAX_FILES.unet);
    expect(graph.out!.class_type).toBe("SaveAudioMP3");
    expect(s.calls.filter((c) => c.url.includes("/history/")).length).toBe(3);
    expect(s.calls.at(-1)!.url).toContain("/view?filename=42_00001_.mp3&subfolder=godwoken-air&type=output");
  });

  it("reports ComfyUI errors and refused jobs as music-error", async () => {
    const failed = { p1: { status: { status_str: "error", completed: false, messages: [["execution_error", { exception_message: "CUDA out of memory.\nTrace" }]] } } };
    const s = fakeServer({ history: [failed] });
    const p = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188", pollMs: 1 }, { http: s.http, sleep: async () => {} });
    expect(await p.generate(req, signal())).toEqual({ ok: false, code: "music-error", detail: "CUDA out of memory." });
    const refused = fakeServer({ promptStatus: 400, history: [] });
    const q = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188" }, { http: refused.http, sleep: async () => {} });
    expect(await q.generate(req, signal())).toMatchObject({ ok: false, code: "music-error", detail: "ComfyUI refused the job: bad node" });
  });

  it("gives up after the duration-based timeout and interrupts the job", async () => {
    const s = fakeServer({ history: [{}] });
    let t = 0;
    const p = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188", pollMs: 1, minTimeoutMs: 1000, msPerAudioSecond: 10 }, { http: s.http, sleep: async () => void (t += 400), now: () => t });
    expect(await p.generate(req, signal())).toMatchObject({ ok: false, code: "music-timeout" });
    expect(s.calls.some((c) => c.url.endsWith("/interrupt"))).toBe(true);
  });

  it("ready() checks the Music3 nodes and model files", async () => {
    const info = (field: string, file: string, node: string) => ({ [node]: { input: { required: { [field]: [[file, "other.safetensors"]] } } } });
    const all = {
      MiniMaxMusic3TextEncode: { MiniMaxMusic3TextEncode: {} },
      UNETLoader: info("unet_name", MINIMAX_FILES.unet, "UNETLoader"),
      CLIPLoader: info("clip_name", MINIMAX_FILES.clip, "CLIPLoader"),
      VAELoader: info("vae_name", MINIMAX_FILES.vae, "VAELoader"),
    };
    const ok = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188" }, { http: fakeServer({ history: [], objectInfo: all }).http });
    expect(await ok.ready()).toEqual({ ok: true });
    const noVae = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188" }, { http: fakeServer({ history: [], objectInfo: { ...all, VAELoader: info("vae_name", "x", "VAELoader") } }).http });
    expect(await noVae.ready()).toMatchObject({ ok: false, reason: expect.stringContaining(MINIMAX_FILES.vae) });
    const down = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188" }, { http: async () => Promise.reject(new Error("ECONNREFUSED")) });
    expect(await down.ready()).toMatchObject({ ok: false, reason: expect.stringContaining("not reachable") });
  });

  it("minimaxGraph wires the template's nodes", () => {
    const g = minimaxGraph(req, { steps: 30, cfg: 1.7, prefix: "x" }) as Record<string, { inputs: Record<string, unknown> }>;
    expect(g.latent!.inputs.seconds).toEqual(["enc", 1]);
    expect(g.sampler!.inputs).toMatchObject({ steps: 30, cfg: 1.7, seed: 42, positive: ["enc", 0], negative: ["neg", 0] });
  });
});

describe("Music_Factory and mock (Req 2.5, 2.6)", () => {
  it("selects comfyui only for a local host and otherwise falls back to the mock with one warning", () => {
    const logs: string[] = [];
    expect(createMusicProvider({ MUSIC_PROVIDER: "comfyui" }, (l) => logs.push(l)).name).toBe("comfyui");
    expect(createMusicProvider({ MUSIC_PROVIDER: " ComfyUI ", COMFYUI_HOST: "127.0.0.1:9000" }, (l) => logs.push(l)).name).toBe("comfyui");
    for (const env of [{ MUSIC_PROVIDER: "comfyui", COMFYUI_HOST: "http://192.168.1.4:8188" }, { MUSIC_PROVIDER: "suno" }, {}, { MUSIC_PROVIDER: "mock" }]) {
      logs.length = 0;
      expect(createMusicProvider(env, (l) => logs.push(l))).toBeInstanceOf(MockMusicProvider);
      expect(logs).toHaveLength(1);
    }
  });

  it("the mock is deterministic and returns a measurable WAV", async () => {
    const a = mockMusicWav(req);
    expect(mockMusicWav(req)).toEqual(a);
    expect(String.fromCharCode(...a.slice(0, 4))).toBe("RIFF");
    expect(await new MockMusicProvider().generate(req)).toEqual({ ok: true, bytes: a });
    expect(a.length).toBe(44 + 60 * 8000);
  });
});
