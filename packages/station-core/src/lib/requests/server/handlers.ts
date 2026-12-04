// Request_API server context: the only place that reads env, the server clock and caller
// addresses for the request line (listener-requests design, "Layering rules").
// Logs carry Request_Ids, statuses and Reject_Reason codes only (Req 10.4, 10.5).
//
// The core never loads station content (station-template Req 2.3): each app's route context passes its own
// RequestContent in, so `content` is a required input here. Moderation stays rule-based; nothing here calls an
// LLM or TTS provider while serving a request (station-template Req 8.4, listener-requests Req 10.6).
import type { ContentRules, Persona } from "../../dj/types";
import type { LicenseIndex } from "../../licenses/types";
import { scheduleForStationTime, type BaseScheduleInputs } from "../../scheduler/schedule-for-time";
import type { BlockConfig, Playlist, Schedule } from "../../scheduler/types";
import { airLogView } from "../air-log";
import { advance } from "../advance";
import { requestableTracks, type ShowLabels } from "../catalog";
import { MAX_BODY_BYTES, STORE_WRITE_RETRIES } from "../constants";
import type { ModerationRules } from "../moderation";
import { REJECT_REASON_TEXT } from "../reject-reason";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "../rules";
import { statusOf } from "../status";
import { createRequestStore, type RequestStore } from "../store";
import { listenerKeyOf, submitRequest } from "../submit";
import type { CryptoPort, RequestState } from "../types";
import { createCryptoPort, resolveSalt } from "./crypto-port";

/** A station's committed content as the Request_API reads it. The app loads it; the core reads no file. */
export interface RequestContent {
  personas: Persona[];
  /** Banned terms for the composer's Copy_Validator; voice rules are only used for prompts. */
  rules: ContentRules;
  moderation: ModerationRules;
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  /** Inputs for scheduleForStationTime: the same base Schedule every client builds. */
  base: BaseScheduleInputs;
  /** The station's request limits and cadence (requestRulesOf its config); today's when absent (Req 8.1 to 8.3). */
  requestRules?: RequestRules;
  /** The visible show label of each block, by block id: names the show a track airs in on the request slip. */
  showLabels?: ShowLabels;
}

export interface HandlerDeps {
  /** The station's content. Required: the core has no default station. */
  content: RequestContent;
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => number;
  log?: (message: string) => void;
  store?: RequestStore;
  crypto?: CryptoPort;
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

export function createRequestHandlers(deps: HandlerDeps): RequestHandlers {
  const { content } = deps;
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m: string) => console.warn(m));
  const store = deps.store ?? createRequestStore(env, log);
  const crypto = deps.crypto ?? createCryptoPort(resolveSalt(env, log));
  // The station's limits and cadence go to the selector, the submission pipeline, the status and the Air_Log.
  const requestRules = content.requestRules ?? DEFAULT_REQUEST_RULES;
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
    for (const at of [t, t + requestRules.airLeadMs + requestRules.ttlMs]) {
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
        const step = advance(state, schedule, t, selectorCtx, requestRules);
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
        const out = submitRequest(
          state,
          body,
          {
            stationTime: t,
            crypto,
            networkAddress,
            moderation: content.moderation,
            playlist: content.playlist,
            licenses: content.licenses,
            blockConfig: content.blockConfig,
            ...(content.showLabels ? { showLabels: content.showLabels } : {}),
          },
          requestRules,
        );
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
        const view = statusOf(record, state.airLog, t, requestRules);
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
      const res = await withState(t, (state) => ({ state, result: airLogView(state, t, content.playlist, requestRules) }));
      return res.ok ? json(res.result) : json(RETRY_LATER, 503);
    },

    catalog() {
      return json({ tracks: requestableTracks(content.playlist, content.licenses, content.showLabels) });
    },
  };
}

const KEY = "__stationRequestHandlers";
type WithHandlers = typeof globalThis & { [KEY]?: RequestHandlers };

/**
 * One process-wide instance, shared by every request route module (Req 9.1). `content` runs only when the instance
 * is first built. Each app is its own deployment and process, so one key per process serves one station.
 */
export function defaultRequestHandlers(content: () => RequestContent): RequestHandlers {
  const g = globalThis as WithHandlers;
  return (g[KEY] ??= createRequestHandlers({ content: content() }));
}
