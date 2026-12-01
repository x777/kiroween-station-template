// LlmProvider interface (Req 2.4). Interface only: no fetch, no Node or browser imports.
import type { CopyPrompt } from "../../dj/types";

export type LlmProviderName = "cloudflare" | "groq" | "gemini" | "ollama" | "mock";

export type LlmFailureCode = "llm-timeout" | "llm-rate-limited" | "llm-error";

export type LlmResult = { ok: true; text: string } | { ok: false; code: LlmFailureCode; detail?: string };

export interface LlmProvider {
  readonly name: LlmProviderName;
  /** True for providers that call a remote API; those are rate limited (Req 2.8). Local Ollama is false. */
  readonly network: boolean;
  generate(prompt: CopyPrompt, signal: AbortSignal): Promise<LlmResult>;
}
