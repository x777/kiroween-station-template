import { describe, expect, it } from "vitest";
import type { CopyPrompt } from "../../dj/types";
import type { FetchLike } from "../http";
import { OllamaLlmProvider, stripThinking } from "./ollama";

const prompt: CopyPrompt = {
  persona: { personaId: "late-night-host", displayName: "Ilse Morrow", tone: "Quiet.", styleRules: ["Be kind."] },
  kind: "intro",
  allowedMentions: [],
  maxWords: 40,
  contentRules: "Be kind.",
};
const signal = () => new AbortController().signal;

type Call = { url: string; init: Parameters<FetchLike>[1] };
function fakeFetch(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: () => "application/json" },
      json: async () => body,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
}

describe("OllamaLlmProvider (Req 1.4 to 1.7)", () => {
  it("posts a non-streaming chat without thinking to the local host", async () => {
    const calls: Call[] = [];
    const p = new OllamaLlmProvider({ host: "http://127.0.0.1:11434", model: "qwen3:8b" }, { fetch: fakeFetch(200, { message: { content: " The lamp is on. " } }, calls) });
    expect(await p.generate(prompt, signal())).toEqual({ ok: true, text: "The lamp is on." });
    expect(calls[0]!.url).toBe("http://127.0.0.1:11434/api/chat");
    const body = JSON.parse(calls[0]!.init.body);
    expect(body).toMatchObject({ model: "qwen3:8b", stream: false, think: false, options: { num_predict: 112 } });
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
    expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
    expect(p.network).toBe(false);
    expect(p.name).toBe("ollama");
  });

  it("strips reasoning and treats an empty remainder as an error", async () => {
    const ok = new OllamaLlmProvider({ host: "http://localhost:11434", model: "m" }, { fetch: fakeFetch(200, { message: { content: "<think>plan</think>Good evening." } }) });
    expect(await ok.generate(prompt, signal())).toEqual({ ok: true, text: "Good evening." });
    const empty = new OllamaLlmProvider({ host: "http://localhost:11434", model: "m" }, { fetch: fakeFetch(200, { message: { content: "<think>still going" } }) });
    expect(await empty.generate(prompt, signal())).toMatchObject({ ok: false, code: "llm-error" });
  });

  it("maps a missing model (404) to llm-error and a hang to llm-timeout", async () => {
    const missing = new OllamaLlmProvider({ host: "http://localhost:11434", model: "m" }, { fetch: fakeFetch(404, { error: "model not found" }) });
    expect(await missing.generate(prompt, signal())).toMatchObject({ ok: false, code: "llm-error" });
    const hang = new OllamaLlmProvider({ host: "http://localhost:11434", model: "m" }, { fetch: () => new Promise(() => {}), timeoutMs: 10 });
    expect(await hang.generate(prompt, signal())).toMatchObject({ ok: false, code: "llm-timeout" });
  });
});

describe("OllamaLlmProvider.complete (generated-music Req 1.2)", () => {
  it("sends the rendered prompts and token budget as given", async () => {
    const calls: Call[] = [];
    const p = new OllamaLlmProvider({ host: "http://127.0.0.1:11434", model: "qwen3:8b" }, { fetch: fakeFetch(200, { message: { content: '<think>x</think>{"title": "A"}' } }, calls) });
    expect(await p.complete({ system: "S", user: "U", maxTokens: 220 }, signal())).toEqual({ ok: true, text: '{"title": "A"}' });
    const body = JSON.parse(calls[0]!.init.body);
    expect(body.messages).toEqual([{ role: "system", content: "S" }, { role: "user", content: "U" }]);
    expect(body.options.num_predict).toBe(220);
  });
});

describe("stripThinking", () => {
  it.each([
    ["plain", "plain"],
    ["<think>a</think> b <THINK>c</THINK>d", "b d"],
    ["before <think>unclosed", "before"],
  ])("%s -> %s", (input, out) => {
    expect(stripThinking(input)).toBe(out);
  });
});
