// LLM_Factory (Req 2.1 to 2.4): the only place that constructs a concrete LlmProvider.
import type { FetchLike } from "../http";
import { MockLlmProvider } from "./mock";
import { CloudflareLlmProvider, GeminiLlmProvider, GroqLlmProvider } from "./network";
import { OllamaLlmProvider } from "./ollama";
import { isAutoModel, parseOllamaHost } from "./ollama-select";
import type { LlmProvider } from "./types";

export type Env = Readonly<Record<string, string | undefined>>;

/** Required variables per network provider, in the order they are checked. */
export const LLM_REQUIRED_ENV = {
  cloudflare: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_LLM_MODEL"],
  groq: ["GROQ_API_KEY", "GROQ_MODEL"],
  gemini: ["GEMINI_API_KEY", "GEMINI_MODEL"],
} as const;

const present = (v: string | undefined): v is string => typeof v === "string" && v.trim() !== "";

/** A received selector value safe to print: never echo something that equals a secret in env. */
export function safeValue(value: string, env: Env): string {
  const secrets = Object.entries(env).filter(([k, v]) => /(_KEY|_TOKEN)$/.test(k) && present(v)).map(([, v]) => v!);
  if (secrets.some((s) => value.includes(s) || s.includes(value.trim()) && value.trim() !== "")) return "<redacted>";
  return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}...` : value);
}

export function createLlmProvider(env: Env, log: (msg: string) => void, deps: { fetch?: FetchLike } = {}): LlmProvider {
  const raw = env.LLM_PROVIDER;
  const name = (raw ?? "").trim().toLowerCase();
  if (name === "mock") {
    log("LLM: using the deterministic mock (LLM_PROVIDER=mock).");
    return new MockLlmProvider();
  }
  if (name === "ollama") {
    const host = parseOllamaHost(env.OLLAMA_HOST);
    if (!host.ok) {
      log(`Warning: LLM_PROVIDER=ollama: ${host.reason}; using the mock LLM.`);
      return new MockLlmProvider();
    }
    if (isAutoModel(env.OLLAMA_MODEL)) {
      log("Warning: LLM_PROVIDER=ollama needs OLLAMA_MODEL, which is not set or not resolved (auto-selection runs in npm run dj:generate); using the mock LLM.");
      return new MockLlmProvider();
    }
    const model = env.OLLAMA_MODEL!.trim();
    log(`LLM: using ollama (${safeValue(model, env)} at ${host.url}).`);
    return new OllamaLlmProvider({ host: host.url, model }, deps.fetch ? { fetch: deps.fetch } : {});
  }
  if (name !== "cloudflare" && name !== "groq" && name !== "gemini") {
    log(
      raw === undefined || raw.trim() === ""
        ? "Warning: LLM_PROVIDER is unset; using the mock LLM."
        : `Warning: LLM_PROVIDER=${safeValue(raw, env)} is not one of cloudflare, groq, gemini, ollama, mock; using the mock LLM.`,
    );
    return new MockLlmProvider();
  }
  const missing = LLM_REQUIRED_ENV[name].find((k) => !present(env[k]));
  if (missing) {
    log(`Warning: LLM_PROVIDER=${name} needs ${missing}, which is not set; using the mock LLM.`);
    return new MockLlmProvider();
  }
  const opts = deps.fetch ? { fetch: deps.fetch } : {};
  log(`LLM: using ${name}.`);
  if (name === "cloudflare") {
    return new CloudflareLlmProvider(
      { accountId: env.CLOUDFLARE_ACCOUNT_ID!.trim(), apiToken: env.CLOUDFLARE_API_TOKEN!.trim(), model: env.CLOUDFLARE_LLM_MODEL!.trim() },
      opts,
    );
  }
  if (name === "groq") return new GroqLlmProvider({ apiKey: env.GROQ_API_KEY!.trim(), model: env.GROQ_MODEL!.trim() }, opts);
  return new GeminiLlmProvider({ apiKey: env.GEMINI_API_KEY!.trim(), model: env.GEMINI_MODEL!.trim() }, opts);
}
