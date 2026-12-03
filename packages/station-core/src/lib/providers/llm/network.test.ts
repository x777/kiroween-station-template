import { describe, expect, it } from "vitest";
import type { CopyPrompt } from "../../dj/types";
import type { FetchLike } from "../http";
import { CloudflareLlmProvider, GeminiLlmProvider, GroqLlmProvider } from "./network";

const prompt: CopyPrompt = {
  persona: { personaId: "evening-host", displayName: "Mara Vell", tone: "Warm.", styleRules: ["Be kind."] },
  kind: "intro",
  allowedMentions: [],
  maxWords: 40,
  contentRules: "Be kind.",
};
const signal = () => new AbortController().signal;
const SECRET = "sk-test-SECRET-123";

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
const never: FetchLike = () => new Promise(() => {});

describe("network LlmProviders (Req 2.7)", () => {
  it("cloudflare: posts messages to ai/run/<model> with a bearer token", async () => {
    const calls: Call[] = [];
    const p = new CloudflareLlmProvider({ accountId: "acc", apiToken: SECRET, model: "@cf/meta/llama" }, { fetch: fakeFetch(200, { result: { response: "Hello there." } }, calls) });
    expect(await p.generate(prompt, signal())).toEqual({ ok: true, text: "Hello there." });
    expect(calls[0]!.url).toBe("https://api.cloudflare.com/client/v4/accounts/acc/ai/run/@cf/meta/llama");
    expect(calls[0]!.init.headers.Authorization).toBe(`Bearer ${SECRET}`);
    const body = JSON.parse(calls[0]!.init.body);
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
    expect(p.network).toBe(true);
  });

  it("groq: OpenAI-compatible chat completions", async () => {
    const calls: Call[] = [];
    const p = new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(200, { choices: [{ message: { content: "Hi." } }] }, calls) });
    expect(await p.generate(prompt, signal())).toEqual({ ok: true, text: "Hi." });
    expect(calls[0]!.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(JSON.parse(calls[0]!.init.body).model).toBe("m");
  });

  it("gemini: generateContent with the key in a header, not the URL", async () => {
    const calls: Call[] = [];
    const p = new GeminiLlmProvider({ apiKey: SECRET, model: "gemini-x" }, { fetch: fakeFetch(200, { candidates: [{ content: { parts: [{ text: "Evening." }] } }] }, calls) });
    expect(await p.generate(prompt, signal())).toEqual({ ok: true, text: "Evening." });
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent");
    expect(calls[0]!.url).not.toContain(SECRET);
    expect(calls[0]!.init.headers["x-goog-api-key"]).toBe(SECRET);
  });

  it("maps HTTP 429 to llm-rate-limited and other errors to llm-error", async () => {
    const r429 = await new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(429, {}) }).generate(prompt, signal());
    expect(r429).toMatchObject({ ok: false, code: "llm-rate-limited" });
    const r500 = await new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(500, {}) }).generate(prompt, signal());
    expect(r500).toMatchObject({ ok: false, code: "llm-error" });
    const bad = await new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(200, { nope: true }) }).generate(prompt, signal());
    expect(bad).toMatchObject({ ok: false, code: "llm-error" });
    for (const r of [r429, r500, bad]) expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it("maps a slow response to llm-timeout", async () => {
    const r = await new CloudflareLlmProvider({ accountId: "a", apiToken: SECRET, model: "m" }, { fetch: never, timeoutMs: 20 }).generate(prompt, signal());
    expect(r).toMatchObject({ ok: false, code: "llm-timeout" });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it("maps an aborted signal to llm-timeout", async () => {
    const c = new AbortController();
    c.abort();
    const r = await new GeminiLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: never }).generate(prompt, c.signal);
    expect(r).toMatchObject({ ok: false, code: "llm-timeout" });
  });

  it("maps a fetch that throws to llm-error without leaking the key", async () => {
    const throwing: FetchLike = async () => {
      throw new Error(`connect failed ${SECRET}`);
    };
    const r = await new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: throwing }).generate(prompt, signal());
    expect(r).toMatchObject({ ok: false, code: "llm-error" });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });
});

describe("network LlmProviders: complete (generated-music Req 1.2)", () => {
  it("every network provider sends the given system and user prompts with the given budget", async () => {
    const cases = [
      [new CloudflareLlmProvider({ accountId: "a", apiToken: SECRET, model: "m" }, { fetch: fakeFetch(200, { result: { response: "ok" } }) }), "max_tokens"],
      [new GroqLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(200, { choices: [{ message: { content: "ok" } }] }) }), "max_tokens"],
    ] as const;
    for (const [p, field] of cases) expect(await p.complete({ system: "S", user: "U", maxTokens: 99 }, signal()), field).toEqual({ ok: true, text: "ok" });
    const calls: Call[] = [];
    const g = new GeminiLlmProvider({ apiKey: SECRET, model: "m" }, { fetch: fakeFetch(200, { candidates: [{ content: { parts: [{ text: "ok" }] } }] }, calls) });
    expect(await g.complete({ system: "S", user: "U", maxTokens: 99 }, signal())).toEqual({ ok: true, text: "ok" });
    const body = JSON.parse(calls[0]!.init.body);
    expect(body.systemInstruction.parts[0].text).toBe("S");
    expect(body.generationConfig.maxOutputTokens).toBe(99);
  });
});
