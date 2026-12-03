import { describe, expect, it } from "vitest";
import { createLlmProvider } from "./factory";

const full = {
  CLOUDFLARE_ACCOUNT_ID: "acc",
  CLOUDFLARE_API_TOKEN: "sk-test-token",
  CLOUDFLARE_LLM_MODEL: "@cf/meta/llama",
  GROQ_API_KEY: "sk-test-groq",
  GROQ_MODEL: "m",
  GEMINI_API_KEY: "sk-test-gemini",
  GEMINI_MODEL: "g",
};

function run(env: Record<string, string | undefined>) {
  const logs: string[] = [];
  const p = createLlmProvider(env, (m) => logs.push(m));
  return { p, logs };
}

describe("createLlmProvider (Req 2.1 to 2.3)", () => {
  it.each(["cloudflare", "groq", "gemini"])("returns %s when its variables are set", (name) => {
    const { p, logs } = run({ ...full, LLM_PROVIDER: name });
    expect(p.name).toBe(name);
    expect(logs.join("\n")).not.toMatch(/sk-test/);
  });

  it.each([
    ["cloudflare", "CLOUDFLARE_ACCOUNT_ID"],
    ["cloudflare", "CLOUDFLARE_API_TOKEN"],
    ["cloudflare", "CLOUDFLARE_LLM_MODEL"],
    ["groq", "GROQ_API_KEY"],
    ["groq", "GROQ_MODEL"],
    ["gemini", "GEMINI_API_KEY"],
    ["gemini", "GEMINI_MODEL"],
  ])("falls back to the mock when %s lacks %s", (name, missing) => {
    const { p, logs } = run({ ...full, LLM_PROVIDER: name, [missing]: "" });
    expect(p.name).toBe("mock");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain(missing);
    expect(logs[0]).not.toMatch(/sk-test/);
  });

  it("uses the mock for mock, unset and unknown values, naming the received value", () => {
    expect(run({ LLM_PROVIDER: "mock" }).p.name).toBe("mock");
    const unset = run({});
    expect(unset.p.name).toBe("mock");
    expect(unset.logs[0]).toMatch(/unset/);
    const unknown = run({ LLM_PROVIDER: "openai" });
    expect(unknown.p.name).toBe("mock");
    expect(unknown.logs[0]).toContain('"openai"');
  });

  it("accepts the value case-insensitively", () => {
    expect(run({ ...full, LLM_PROVIDER: " Groq " }).p.name).toBe("groq");
  });

  it("returns ollama for a resolved model on a loopback host (local-ollama Req 1.1)", () => {
    const { p, logs } = run({ LLM_PROVIDER: "Ollama", OLLAMA_MODEL: "qwen3:8b", OLLAMA_HOST: "localhost" });
    expect(p.name).toBe("ollama");
    expect(p.network).toBe(false);
    expect(logs).toEqual(['LLM: using ollama ("qwen3:8b" at http://localhost:11434).']);
  });

  it.each([
    [{ OLLAMA_MODEL: "qwen3:8b", OLLAMA_HOST: "203.0.113.7" }, "this machine"],
    [{ OLLAMA_MODEL: "auto" }, "OLLAMA_MODEL"],
    [{ OLLAMA_MODEL: "" }, "OLLAMA_MODEL"],
  ])("falls back to the mock for ollama with %o (local-ollama Req 1.2, 1.3)", (vars, needle) => {
    const { p, logs } = run({ LLM_PROVIDER: "ollama", ...vars });
    expect(p.name).toBe("mock");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain(needle);
  });
});
