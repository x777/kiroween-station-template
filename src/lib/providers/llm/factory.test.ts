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
});
