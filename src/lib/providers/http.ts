// Shared REST call with timeout and status mapping for network providers.
// Error details never include request headers, URLs with secrets, or keys.

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export type HttpOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; kind: "timeout" | "rate-limited" | "error"; detail: string };

export interface PostOptions<T> {
  fetch: FetchLike;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  signal: AbortSignal;
  read(res: Awaited<ReturnType<FetchLike>>): Promise<T | undefined>;
}

export function defaultFetch(): FetchLike {
  return ((url, init) => globalThis.fetch(url, init)) as FetchLike;
}

export async function postWithTimeout<T>(opts: PostOptions<T>): Promise<HttpOutcome<T>> {
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  if (opts.signal.aborted) return { ok: false, kind: "timeout", detail: "aborted before the request" };
  opts.signal.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      resolve("timeout");
    }, opts.timeoutMs);
  });
  const abort = new Promise<"timeout">((resolve) => opts.signal.addEventListener("abort", () => resolve("timeout"), { once: true }));
  try {
    const call = (async (): Promise<HttpOutcome<T>> => {
      const res = await opts.fetch(opts.url, {
        method: "POST",
        headers: opts.headers,
        body: JSON.stringify(opts.body),
        signal: controller.signal,
      });
      if (res.status === 429) return { ok: false, kind: "rate-limited", detail: "HTTP 429" };
      if (!res.ok) return { ok: false, kind: "error", detail: `HTTP ${res.status}` };
      const value = await opts.read(res);
      if (value === undefined) return { ok: false, kind: "error", detail: "unexpected response body" };
      return { ok: true, value };
    })();
    const winner = await Promise.race([call, timeout, abort]);
    if (winner === "timeout") return { ok: false, kind: "timeout", detail: `no response within ${opts.timeoutMs} ms` };
    return winner;
  } catch (e) {
    if (timedOut || opts.signal.aborted) return { ok: false, kind: "timeout", detail: `no response within ${opts.timeoutMs} ms` };
    return { ok: false, kind: "error", detail: (e as Error)?.name === "SyntaxError" ? "unparsable response" : "request failed" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    opts.signal.removeEventListener("abort", onAbort);
  }
}
