// Request_API server context: the only place that reads env, the server clock and caller
// addresses for the request line (listener-requests design, "Layering rules").
// Logs carry Request_Ids, statuses and Reject_Reason codes only (Req 10.4, 10.5).
import { airLogView } from "@/lib/requests/air-log";
import { advance } from "@/lib/requests/advance";
import { requestableTracks } from "@/lib/requests/catalog";
import { AIR_LEAD_MS, MAX_BODY_BYTES, REQUEST_TTL_MS, STORE_WRITE_RETRIES } from "@/lib/requests/constants";
import { REJECT_REASON_TEXT } from "@/lib/requests/reject-reason";
import { statusOf } from "@/lib/requests/status";
import { createRequestStore, type RequestStore } from "@/lib/requests/store";
import { listenerKeyOf, submitRequest } from "@/lib/requests/submit";
import type { CryptoPort, RequestState } from "@/lib/requests/types";
import { scheduleForStationTime } from "@station/core/lib/scheduler/schedule-for-time";
import type { Schedule } from "@station/core/lib/scheduler/types";
import { loadCommittedContent, type RequestContent } from "./content";
import { createCryptoPort, resolveSalt } from "./crypto-port";

export interface HandlerDeps {
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
  log?: (message: string) => void;
  store?: RequestStore;
  crypto?: CryptoPort;
  content?: Partial<RequestContent>;
}

export interface RequestHandlers {
  submit(request: Request): Promise<Response>;
  status(request: Request, requestId: string): Promise<Response>;
  airLog(): Promise<Response>;
  catalog(): Response;
}

export const LISTENER_TOKEN_HEADER = "x-listener-token";
const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const NOT_FOUND = { status: "not_found" } as const;
const RETRY_LATER = { status: "retry_later", reasonText: "The request line is busy for a moment. Please send that again." } as const;

/** Read at most `limit` bytes; null when the body is larger (Req 1.4). */
async function readBodyCapped(request: Request, limit: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(all);
}

/** The caller's address as the platform reports it; only its keyed hash is ever stored. */
function networkAddressOf(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  const first = fwd?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function createRequestHandlers(deps: HandlerDeps = {}): RequestHandlers {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m: string) => console.warn(m));
  const content: RequestContent = { ...loadCommittedContent(), ...deps.content };
  const store = deps.store ?? createRequestStore(env, log);
  const crypto = deps.crypto ?? createCryptoPort(resolveSalt(env, log));
  const selectorCtx = {
    personas: content.personas,
    blockConfig: content.blockConfig,
    playlist: content.playlist,
    licenses: content.licenses,
    rules: content.rules,
  };

  /** Base Schedules covering now through the longest possible Air_Slot (now + lead + TTL). */
  function schedulesFor(t: number): Schedule[] {
    const out: Schedule[] = [];
    for (const at of [t, t + AIR_LEAD_MS + REQUEST_TTL_MS]) {
      const s = scheduleForStationTime(at, content.base).schedule;
      if (!out.some((x) => x.date === s.date)) out.push(s);
    }
    return out;
  }

  /**
   * Load, run the Request_Advancer, apply `op`, compare-and-set save. On a version conflict
   * reload and retry up to STORE_WRITE_RETRIES times (Req 9.5); then give up (Req 9.6).
   */
  async function withState<T>(t: number, op: (s: RequestState) => { state: RequestState; result: T; events?: string[] }): Promise<{ ok: true; result: T } | { ok: false }> {
    for (let attempt = 0; attempt <= STORE_WRITE_RETRIES; attempt++) {
      const loaded = await store.load();
      const events: string[] = [];
      let state = loaded;
      for (const schedule of schedulesFor(t)) {
        const step = advance(state, schedule, t, selectorCtx);
        state = step.state;
        for (const a of step.newAssignments) events.push(`${a.requestId} scheduled`);
        for (const r of step.rejections) events.push(`${r.requestId} rejected ${r.reason}`);
      }
      const done = op(state);
      const saved = await store.save(done.state, loaded.version);
      if (saved.ok) {
        for (const e of [...events, ...(done.events ?? [])]) log(`[requests] ${e}`);
        return { ok: true, result: done.result };
      }
    }
    log("[requests] store write refused after retries; asked the caller to retry later");
    return { ok: false };
  }

  return {
    async submit(request) {
      const t = now();
      const body = await readBodyCapped(request, MAX_BODY_BYTES);
      const networkAddress = networkAddressOf(request);
      const res = await withState(t, (state) => {
        const out = submitRequest(state, body, {
          stationTime: t,
          crypto,
          networkAddress,
          moderation: content.moderation,
          playlist: content.playlist,
          licenses: content.licenses,
        });
        const r = out.response;
        return { state: out.state, result: r, events: [`${r.requestId ?? "-"} ${r.status}${r.reason ? ` ${r.reason}` : ""}`] };
      });
      if (!res.ok) return json(RETRY_LATER, 503);
      const r = res.result;
      if (r.status === "queued") return json(r, 201);
      return json(r, r.reason === "rate_limited" ? 429 : 422);
    },

    async status(request, requestId) {
      const t = now();
      const token = request.headers.get(LISTENER_TOKEN_HEADER) ?? "";
      const res = await withState(t, (state) => {
        const record = typeof requestId === "string" && Object.hasOwn(state.records, requestId) ? state.records[requestId] : undefined;
        if (!record || token === "" || listenerKeyOf(crypto, token) !== record.listenerKey) return { state, result: null };
        const view = statusOf(record, state.airLog, t);
        return {
          state,
          result: {
            requestId: record.requestId,
            status: view.status,
            ...(view.reason ? { reason: view.reason, reasonText: REJECT_REASON_TEXT[view.reason] } : {}),
            track: { file: record.trackFile, title: content.licenses.title(record.trackFile) ?? "", artist: content.licenses.artist(record.trackFile) ?? "" },
            ...(view.airedMs !== undefined ? { airedMs: view.airedMs } : {}),
            utcMs: t,
          },
        };
      });
      if (!res.ok) return json(RETRY_LATER, 503);
      // Unknown id and wrong token give the same body, so existence is not revealed (Req 5.7).
      return res.result ? json(res.result) : json(NOT_FOUND, 404);
    },

    async airLog() {
      const t = now();
      const res = await withState(t, (state) => ({ state, result: airLogView(state, t, content.playlist) }));
      return res.ok ? json(res.result) : json(RETRY_LATER, 503);
    },

    catalog() {
      return json({ tracks: requestableTracks(content.playlist, content.licenses) });
    },
  };
}

const KEY = "__godwokenAirRequestHandlers";
type WithHandlers = typeof globalThis & { [KEY]?: RequestHandlers };

/** One process-wide instance, shared by every request route module (Req 9.1). */
export function defaultRequestHandlers(): RequestHandlers {
  const g = globalThis as WithHandlers;
  return (g[KEY] ??= createRequestHandlers());
}
