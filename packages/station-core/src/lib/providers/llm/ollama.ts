// Local Ollama LlmProvider (local-ollama Req 1.4 to 1.7). Constructed only by createLlmProvider,
// which has already checked that the host is this machine.
import { renderPrompt } from "../../dj/copy-prompt";
import type { CopyPrompt } from "../../dj/types";
import { defaultFetch, postWithTimeout, type FetchLike } from "../http";
import { maxTokens } from "./network";
import type { LlmProvider, LlmResult, TextRequest } from "./types";

/** Local calls may include loading the model into memory, so they get longer than LLM_TIMEOUT_MS. */
export const OLLAMA_TIMEOUT_MS = 120_000;

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";

/** Drop reasoning blocks some local models emit even with think: false. */
export function stripThinking(text: string): string {
  const closed = text.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const open = closed.search(/<think>/i);
  return (open >= 0 ? closed.slice(0, open) : closed).trim();
}

export class OllamaLlmProvider implements LlmProvider {
  readonly name = "ollama" as const;
  readonly network = false;
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  constructor(
    private readonly cfg: { host: string; model: string },
    opts: { fetch?: FetchLike; timeoutMs?: number } = {},
  ) {
    this.fetch = opts.fetch ?? defaultFetch();
    this.timeoutMs = opts.timeoutMs ?? OLLAMA_TIMEOUT_MS;
  }

  async generate(prompt: CopyPrompt, signal: AbortSignal): Promise<LlmResult> {
    const { system, user } = renderPrompt(prompt);
    return this.chat({ system, user, maxTokens: maxTokens(prompt) }, signal);
  }

  async complete(request: TextRequest, signal: AbortSignal): Promise<LlmResult> {
    return this.chat(request, signal);
  }

  private async chat(req: TextRequest, signal: AbortSignal): Promise<LlmResult> {
    const out = await postWithTimeout<string>({
      fetch: this.fetch,
      url: `${this.cfg.host}/api/chat`,
      headers: { "Content-Type": "application/json" },
      body: {
        model: this.cfg.model,
        messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }],
        stream: false,
        think: false,
        keep_alive: "10m",
        options: { temperature: 0.7, num_predict: req.maxTokens },
      },
      timeoutMs: this.timeoutMs,
      signal,
      read: async (res) => {
        const json = await res.json();
        const content = isObj(json) && isObj(json.message) ? json.message.content : undefined;
        const text = typeof content === "string" ? stripThinking(content) : "";
        return text !== "" ? text : undefined;
      },
    });
    if (out.ok) return { ok: true, text: out.value };
    return { ok: false, code: out.kind === "timeout" ? "llm-timeout" : out.kind === "rate-limited" ? "llm-rate-limited" : "llm-error", detail: out.detail };
  }
}
