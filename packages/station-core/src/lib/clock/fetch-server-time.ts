import type { EpochMs } from "./types";

/** The subset of a fetch Response this module reads. */
export interface FetchLikeResponse {
  ok: boolean;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

/** Injected fetch (Req 10.3); the browser `fetch` satisfies it. */
export type FetchLike = (url: string, init?: { cache?: "no-store"; headers?: Record<string, string> }) => Promise<FetchLikeResponse>;

/**
 * Build the Time_Source fetch for the station clock.
 * Reads `utcMs` from the time route body; if that is unusable, falls back to the
 * response's HTTP `Date` header (1 s resolution). Rejects when neither works, so the
 * clock retries or degrades.
 */
export function createFetchServerTime(fetchImpl: FetchLike, url = "/api/time"): () => Promise<EpochMs> {
  return async () => {
    const res = await fetchImpl(url, { cache: "no-store" });
    if (res.ok) {
      try {
        const body = await res.json();
        const utcMs = (body as { utcMs?: unknown } | null)?.utcMs;
        if (typeof utcMs === "number" && Number.isFinite(utcMs)) return utcMs;
      } catch {
        // fall through to the Date header
      }
    }
    const header = res.headers.get("date");
    if (header) {
      const parsed = Date.parse(header);
      if (Number.isFinite(parsed)) return parsed;
    }
    throw new Error("time source gave neither utcMs nor a Date header");
  };
}
