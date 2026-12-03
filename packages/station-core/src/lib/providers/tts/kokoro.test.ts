import { describe, expect, it } from "vitest";
import { createTtsProvider } from "./factory";
import { KokoroTtsProvider } from "./kokoro";
import type { ChildLike, SpawnLike } from "./piper";

const MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 1, 2, 3]);

function fakeSpawn(mode: "ok" | "fail" | "hang", calls: { bin: string; args: string[]; stdin: string }[]): SpawnLike {
  return (bin, args) => {
    const call = { bin, args, stdin: "" };
    calls.push(call);
    const on: Record<string, ((x: never) => void)[]> = {};
    const child: ChildLike = {
      stdin: { write: (d: string) => (call.stdin += d), end: () => undefined },
      stdout: { on: (_e, fn) => ((on.data ??= []).push(fn as never), undefined) },
      on: (e: string, fn: (x: never) => void) => ((on[e] ??= []).push(fn), undefined),
      kill: () => undefined,
    } as ChildLike;
    if (mode !== "hang")
      setTimeout(() => {
        if (mode === "ok") for (const fn of on.data ?? []) fn(MP3 as never);
        for (const fn of on.close ?? []) fn((mode === "ok" ? 0 : 1) as never);
      }, 0);
    return child;
  };
}

describe("KokoroTtsProvider", () => {
  const cfg = { python: "python", model: "kokoro.onnx", voices: "voices.bin" };

  it("passes the model, the voice pack and the voice id, writes the text to stdin and returns the bytes", async () => {
    const calls: { bin: string; args: string[]; stdin: string }[] = [];
    const p = new KokoroTtsProvider(cfg, { spawn: fakeSpawn("ok", calls), script: "kokoro-tts.py" });
    const r = await p.synthesize("Good evening.", "am_michael@0.95", new AbortController().signal);
    expect(r).toEqual({ ok: true, kind: "audio", bytes: MP3 });
    expect(calls[0]).toEqual({ bin: "python", args: ["kokoro-tts.py", "kokoro.onnx", "voices.bin", "am_michael@0.95"], stdin: "Good evening." });
  });

  it("reports a failed process and a timeout", async () => {
    const fail = new KokoroTtsProvider(cfg, { spawn: fakeSpawn("fail", []), script: "s" });
    expect(await fail.synthesize("x", "af_heart", new AbortController().signal)).toMatchObject({ ok: false, code: "tts-error" });
    const hang = new KokoroTtsProvider(cfg, { spawn: fakeSpawn("hang", []), script: "s", timeoutMs: 20 });
    expect(await hang.synthesize("x", "af_heart", new AbortController().signal)).toMatchObject({ ok: false, code: "tts-timeout" });
  });

  it("is built by the factory only when its three files exist", () => {
    const env = { TTS_PROVIDER: "kokoro", KOKORO_PYTHON: "/py", KOKORO_MODEL: "/m.onnx", KOKORO_VOICES: "/v.bin" };
    const logs: string[] = [];
    expect(createTtsProvider(env, (l) => logs.push(l), { fileExists: () => true }).name).toBe("kokoro");
    expect(createTtsProvider(env, (l) => logs.push(l), { fileExists: (f) => f !== "/v.bin" }).name).toBe("mock");
    expect(logs.at(-1)).toContain("KOKORO_VOICES");
    expect(createTtsProvider({ ...env, KOKORO_MODEL: "" }, (l) => logs.push(l), { fileExists: () => true }).name).toBe("mock");
  });
});
