// Feature: ai-dj-tts, Property 3: Provider factories fall back to the mock and never log secrets
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { LLM_REQUIRED_ENV, createLlmProvider } from "./llm/factory";
import { TTS_REQUIRED_ENV, createTtsProvider } from "./tts/factory";

const ALL_VARS = [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_LLM_MODEL",
  "CLOUDFLARE_TTS_MODEL",
  "GROQ_API_KEY",
  "GROQ_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "PIPER_BIN",
  "PIPER_VOICE_MODEL",
] as const;

const arbSecretish = fc.stringMatching(/^[A-Za-z0-9]{6,16}$/).map((s) => `sk-test-${s}`);
const arbValue = fc.oneof(fc.constant(undefined), fc.constant(""), fc.constant("  "), arbSecretish);
const arbSelector = (names: string[]) =>
  fc.oneof(fc.constant(undefined), fc.constant(""), fc.constantFrom(...names), fc.constantFrom(...names).map((n) => ` ${n.toUpperCase()} `), fc.constantFrom("openai", "espeak", "none", "Mock2"));

const arbEnv = fc.record({
  vars: fc.record(Object.fromEntries(ALL_VARS.map((k) => [k, arbValue])) as Record<(typeof ALL_VARS)[number], fc.Arbitrary<string | undefined>>),
  llm: arbSelector(["cloudflare", "groq", "gemini", "mock"]),
  tts: arbSelector(["cloudflare", "piper", "mock"]),
  files: fc.record({ bin: fc.boolean(), model: fc.boolean() }),
});

const present = (v: string | undefined) => typeof v === "string" && v.trim() !== "";

describe("provider factories", () => {
  it("Property 3: the named provider only when fully configured, else the mock with one warning and no secrets", () => {
    fc.assert(
      fc.property(arbEnv, ({ vars, llm, tts, files }) => {
        const env: Record<string, string | undefined> = { ...vars, LLM_PROVIDER: llm, TTS_PROVIDER: tts };
        const secrets = Object.entries(env).filter(([k, v]) => /(_KEY|_TOKEN)$/.test(k) && present(v)).map(([, v]) => v!);

        const llmLogs: string[] = [];
        const l = createLlmProvider(env, (m) => llmLogs.push(m));
        const lName = (llm ?? "").trim().toLowerCase();
        const lKnown = lName === "cloudflare" || lName === "groq" || lName === "gemini";
        const lFirstMissing = lKnown ? LLM_REQUIRED_ENV[lName].find((k) => !present(env[k])) : undefined;
        if (lKnown && !lFirstMissing) ok(l.name === lName, () => `expected ${lName}, got ${l.name}`);
        else {
          ok(l.name === "mock", () => `expected mock for ${llm}, got ${l.name}`);
          ok(llmLogs.length === 1, () => `expected one log line, got ${llmLogs.length}`);
          if (lFirstMissing) ok(llmLogs[0]!.includes(lFirstMissing), "warning does not name the missing variable");
          else if (lName !== "mock" && lName !== "") ok(llmLogs[0]!.includes(JSON.stringify(llm)), "warning does not name the value");
        }

        const ttsLogs: string[] = [];
        const exists = (p: string) => (p === env.PIPER_BIN?.trim() ? files.bin : p === env.PIPER_VOICE_MODEL?.trim() ? files.model : false);
        const t = createTtsProvider(env, (m) => ttsLogs.push(m), { fileExists: exists });
        const tName = (tts ?? "").trim().toLowerCase();
        const tKnown = tName === "cloudflare" || tName === "piper";
        const tFirstMissing = tKnown ? TTS_REQUIRED_ENV[tName].find((k) => !present(env[k])) : undefined;
        const fileMissing = tName === "piper" && !tFirstMissing && (!exists(env.PIPER_BIN!.trim()) || !exists(env.PIPER_VOICE_MODEL!.trim()));
        if (tKnown && !tFirstMissing && !fileMissing) ok(t.name === tName, () => `expected ${tName}, got ${t.name}`);
        else {
          ok(t.name === "mock", () => `expected mock for ${tts}, got ${t.name}`);
          ok(ttsLogs.length === 1, () => `expected one log line, got ${ttsLogs.length}`);
          if (tFirstMissing) ok(ttsLogs[0]!.includes(tFirstMissing), "warning does not name the missing variable");
        }

        for (const line of [...llmLogs, ...ttsLogs]) for (const s of secrets) ok(!line.includes(s), () => `secret logged: ${line}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
