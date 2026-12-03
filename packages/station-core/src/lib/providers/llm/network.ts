// Network LlmProviders over REST (Req 2.1, 2.7). Constructed only by createLlmProvider.
import { LLM_TIMEOUT_MS } from "../../dj/constants";
import { renderPrompt } from "../../dj/copy-prompt";
import type { CopyPrompt } from "../../dj/types";
import { defaultFetch, postWithTimeout, type FetchLike, type HttpOutcome } from "../http";
import type { LlmProvider, LlmProviderName, LlmResult, TextRequest } from "./types";

export interface NetworkLlmOptions {
  fetch?: FetchLike;
  timeoutMs?: number;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
/** Generous token budget: about 1.5 tokens per word plus headroom. */
export const maxTokens = (prompt: CopyPrompt) => Math.ceil(prompt.maxWords * 2) + 32;

function toResult(out: HttpOutcome<string>): LlmResult {
  if (out.ok) return { ok: true, text: out.value };
  const code = out.kind === "timeout" ? "llm-timeout" : out.kind === "rate-limited" ? "llm-rate-limited" : "llm-error";
  return { ok: false, code, detail: out.detail };
}

abstract class RestLlmProvider implements LlmProvider {
  abstract readonly name: LlmProviderName;
  readonly network = true;
  protected readonly fetch: FetchLike;
  protected readonly timeoutMs: number;
  constructor(opts: NetworkLlmOptions = {}) {
    this.fetch = opts.fetch ?? defaultFetch();
    this.timeoutMs = opts.timeoutMs ?? LLM_TIMEOUT_MS;
  }
  /** Request for rendered system and user prompts with a token budget. */
  protected abstract request(req: TextRequest): { url: string; headers: Record<string, string>; body: unknown };
  protected abstract extract(json: unknown): string | undefined;

  async generate(prompt: CopyPrompt, signal: AbortSignal): Promise<LlmResult> {
    const { system, user } = renderPrompt(prompt);
    return this.complete({ system, user, maxTokens: maxTokens(prompt) }, signal);
  }

  async complete(request: TextRequest, signal: AbortSignal): Promise<LlmResult> {
    const req = this.request(request);
    const out = await postWithTimeout<string>({
      fetch: this.fetch,
      ...req,
      timeoutMs: this.timeoutMs,
      signal,
      read: async (res) => {
        const text = this.extract(await res.json());
        return typeof text === "string" && text.trim() !== "" ? text : undefined;
      },
    });
    return toResult(out);
  }
}

export class CloudflareLlmProvider extends RestLlmProvider {
  readonly name = "cloudflare" as const;
  constructor(
    private readonly cfg: { accountId: string; apiToken: string; model: string },
    opts?: NetworkLlmOptions,
  ) {
    super(opts);
  }
  protected request({ system, user, maxTokens: max }: TextRequest) {
    return {
      url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.cfg.accountId)}/ai/run/${this.cfg.model}`,
      headers: { Authorization: `Bearer ${this.cfg.apiToken}`, "Content-Type": "application/json" },
      body: { messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: max },
    };
  }
  protected extract(json: unknown) {
    const r = isObj(json) && isObj(json.result) ? json.result.response : undefined;
    return typeof r === "string" ? r : undefined;
  }
}

export class GroqLlmProvider extends RestLlmProvider {
  readonly name = "groq" as const;
  constructor(
    private readonly cfg: { apiKey: string; model: string },
    opts?: NetworkLlmOptions,
  ) {
    super(opts);
  }
  protected request({ system, user, maxTokens: max }: TextRequest) {
    return {
      url: "https://api.groq.com/openai/v1/chat/completions",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json" },
      body: {
        model: this.cfg.model,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature: 0.7,
        max_tokens: max,
      },
    };
  }
  protected extract(json: unknown) {
    const choices = isObj(json) && Array.isArray(json.choices) ? json.choices : [];
    const msg = isObj(choices[0]) && isObj(choices[0].message) ? choices[0].message.content : undefined;
    return typeof msg === "string" ? msg : undefined;
  }
}

export class GeminiLlmProvider extends RestLlmProvider {
  readonly name = "gemini" as const;
  constructor(
    private readonly cfg: { apiKey: string; model: string },
    opts?: NetworkLlmOptions,
  ) {
    super(opts);
  }
  protected request({ system, user, maxTokens: max }: TextRequest) {
    return {
      // The key goes in a header, not the URL, so it never shows up in URL logs.
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.cfg.model)}:generateContent`,
      headers: { "x-goog-api-key": this.cfg.apiKey, "Content-Type": "application/json" },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: max, temperature: 0.7 },
      },
    };
  }
  protected extract(json: unknown) {
    const cands = isObj(json) && Array.isArray(json.candidates) ? json.candidates : [];
    const parts = isObj(cands[0]) && isObj(cands[0].content) && Array.isArray(cands[0].content.parts) ? cands[0].content.parts : [];
    const text = parts.map((p) => (isObj(p) && typeof p.text === "string" ? p.text : "")).join("");
    return text || undefined;
  }
}
