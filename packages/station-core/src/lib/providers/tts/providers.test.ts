import { describe, expect, it } from "vitest";
import { measureAudioDurationMs } from "../../dj/audio-duration";
import type { FetchLike } from "../http";
import { CloudflareTtsProvider } from "./cloudflare";
import { createTtsProvider } from "./factory";
import { MockTtsProvider } from "./mock";
import { PiperTtsProvider, type ChildLike, type SpawnLike } from "./piper";

const SECRET = "sk-test-cf-token";
const signal = () => new AbortController().signal;

describe("MockTtsProvider (Req 6.7)", () => {
  it("returns text-only with the Estimated_Duration", async () => {
    expect(await new MockTtsProvider().synthesize("one two three")).toEqual({ ok: true, kind: "text-only", estimatedMs: 1200 });
  });
});

describe("CloudflareTtsProvider", () => {
  it("posts the text and language and returns raw bytes", async () => {
    const calls: { url: string; body: string; auth: string | undefined }[] = [];
    const fetch: FetchLike = async (url, init) => {
      calls.push({ url, body: init.body, auth: init.headers.Authorization });
      return { ok: true, status: 200, headers: { get: () => "audio/mpeg" }, json: async () => ({}), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
    };
    const p = new CloudflareTtsProvider({ accountId: "acc", apiToken: SECRET, model: "@cf/myshell-ai/melotts" }, { fetch });
    const r = await p.synthesize("Hello there.", "en", signal());
    expect(r).toEqual({ ok: true, kind: "audio", bytes: new Uint8Array([1, 2, 3]) });
    expect(calls[0]!.url).toBe("https://api.cloudflare.com/client/v4/accounts/acc/ai/run/@cf/myshell-ai/melotts");
    expect(JSON.parse(calls[0]!.body)).toEqual({ prompt: "Hello there.", lang: "en" });
    expect(calls[0]!.auth).toBe(`Bearer ${SECRET}`);
  });

  it("decodes base64 audio from a JSON response", async () => {
    const fetch: FetchLike = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({ result: { audio: btoa("abc") } }),
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    const r = await new CloudflareTtsProvider({ accountId: "a", apiToken: SECRET, model: "m" }, { fetch }).synthesize("x", "en", signal());
    expect(r).toEqual({ ok: true, kind: "audio", bytes: new Uint8Array([97, 98, 99]) });
  });

  it("maps a slow call to tts-timeout and errors to tts-error", async () => {
    const never: FetchLike = () => new Promise(() => {});
    const slow = await new CloudflareTtsProvider({ accountId: "a", apiToken: SECRET, model: "m" }, { fetch: never, timeoutMs: 20 }).synthesize("x", "en", signal());
    expect(slow).toMatchObject({ ok: false, code: "tts-timeout" });
    const failing: FetchLike = async () => ({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) });
    const err = await new CloudflareTtsProvider({ accountId: "a", apiToken: SECRET, model: "m" }, { fetch: failing }).synthesize("x", "en", signal());
    expect(err).toMatchObject({ ok: false, code: "tts-error" });
    expect(JSON.stringify([slow, err])).not.toContain(SECRET);
  });
});

type Rec = { killed: boolean; stdin: string; args?: string[] };
/** Fake Piper child: emits PCM on stdout and closes, or hangs until killed. */
function fakeSpawn(behaviour: "ok" | "hang" | "fail", record: Rec): SpawnLike {
  return (_bin, args) => {
    record.args = args;
    const handlers: Record<string, ((x: never) => void)[]> = {};
    const emit = (ev: string, x: unknown) => (handlers[ev] ?? []).forEach((h) => h(x as never));
    const child: ChildLike = {
      stdin: {
        write: (d: string) => (record.stdin += d),
        end: () => {
          if (behaviour === "ok") {
            setTimeout(() => {
              emit("data", new Uint8Array(22050 * 2));
              emit("close", 0);
            }, 0);
          }
          if (behaviour === "fail") setTimeout(() => emit("close", 1), 0);
        },
      },
      stdout: { on: (ev: string, fn: (c: Uint8Array) => void) => (handlers[ev] ??= []).push(fn as never) },
      on: ((ev: string, fn: (x: never) => void) => (handlers[ev] ??= []).push(fn)) as ChildLike["on"],
      kill: () => {
        record.killed = true;
      },
    };
    return child;
  };
}

describe("PiperTtsProvider", () => {
  it("sends text on stdin and wraps raw PCM in a measurable WAV", async () => {
    const rec: Rec = { killed: false, stdin: "" };
    const p = new PiperTtsProvider({ bin: "piper", model: "voice.onnx" }, { spawn: fakeSpawn("ok", rec), sampleRate: () => 22050 });
    const r = await p.synthesize("Good evening.", "en_US-ljspeech-high", signal());
    expect(rec.stdin).toBe("Good evening.");
    expect(rec.args).toEqual(["--model", "voice.onnx", "--output_raw"]);
    expect(r.ok && r.kind === "audio" && measureAudioDurationMs(r.bytes)).toBe(1000);
  });

  it("kills the child on abort and reports tts-timeout", async () => {
    const rec: Rec = { killed: false, stdin: "" };
    const c = new AbortController();
    const p = new PiperTtsProvider({ bin: "piper", model: "m" }, { spawn: fakeSpawn("hang", rec), sampleRate: () => 22050 });
    const pending = p.synthesize("x", "v", c.signal);
    c.abort();
    expect(await pending).toMatchObject({ ok: false, code: "tts-timeout" });
    expect(rec.killed).toBe(true);
  });

  it("kills the child after the timeout", async () => {
    const rec: Rec = { killed: false, stdin: "" };
    const p = new PiperTtsProvider({ bin: "piper", model: "m" }, { spawn: fakeSpawn("hang", rec), sampleRate: () => 22050, timeoutMs: 20 });
    expect(await p.synthesize("x", "v", signal())).toMatchObject({ ok: false, code: "tts-timeout" });
    expect(rec.killed).toBe(true);
  });

  it("maps a non-zero exit to tts-error", async () => {
    const rec: Rec = { killed: false, stdin: "" };
    const p = new PiperTtsProvider({ bin: "piper", model: "m" }, { spawn: fakeSpawn("fail", rec), sampleRate: () => 22050 });
    expect(await p.synthesize("x", "v", signal())).toMatchObject({ ok: false, code: "tts-error" });
  });
});

describe("createTtsProvider (Req 6.1, 6.2)", () => {
  const cf = { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: SECRET, CLOUDFLARE_TTS_MODEL: "@cf/myshell-ai/melotts" };
  const piper = { PIPER_BIN: "/opt/piper", PIPER_VOICE_MODEL: "/opt/voice.onnx" };
  const run = (env: Record<string, string | undefined>, exists: (path: string) => boolean = () => true) => {
    const logs: string[] = [];
    const p = createTtsProvider(env, (m) => logs.push(m), { fileExists: exists });
    return { p, logs };
  };

  it("returns cloudflare and piper when configured", () => {
    expect(run({ ...cf, TTS_PROVIDER: "cloudflare" }).p.name).toBe("cloudflare");
    expect(run({ ...piper, TTS_PROVIDER: "piper" }).p.name).toBe("piper");
  });

  it.each([
    [{ TTS_PROVIDER: undefined }, /unset/],
    [{ TTS_PROVIDER: "espeak" }, /"espeak"/],
    [{ TTS_PROVIDER: "cloudflare", ...cf, CLOUDFLARE_API_TOKEN: "" }, /CLOUDFLARE_API_TOKEN/],
    [{ TTS_PROVIDER: "cloudflare", ...cf, CLOUDFLARE_TTS_MODEL: undefined }, /CLOUDFLARE_TTS_MODEL/],
    [{ TTS_PROVIDER: "piper", PIPER_BIN: "/opt/piper" }, /PIPER_VOICE_MODEL/],
  ])("falls back to the mock for %o", (env, reason) => {
    const { p, logs } = run(env);
    expect(p.name).toBe("mock");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(reason);
    expect(logs[0]).not.toContain(SECRET);
  });

  it("falls back to the mock when the piper binary or model file is missing", () => {
    const { p, logs } = run({ ...piper, TTS_PROVIDER: "piper" }, (path) => path !== "/opt/piper");
    expect(p.name).toBe("mock");
    expect(logs[0]).toContain("PIPER_BIN");
    expect(run({ ...piper, TTS_PROVIDER: "piper" }, (path) => path !== "/opt/voice.onnx").logs[0]).toContain("PIPER_VOICE_MODEL");
  });

  it("uses the mock for TTS_PROVIDER=mock", () => {
    expect(run({ TTS_PROVIDER: "mock" }).p.name).toBe("mock");
  });
});
