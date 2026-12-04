// Submission pipeline (Req 1, 2, 3, 4). Pure: state in, state out; time, keys and ids are injected.
// The limits are the station's Request_Rules (station-template task 9.14), today's by default.
import type { LicenseIndex } from "../licenses/types";
import type { BlockConfig, Playlist } from "../scheduler/types";
import { blockOnAir, blocksAiring, isRequestable, type ShowLabels } from "./catalog";
import { LISTENER_TOKEN_MAX, LISTENER_TOKEN_MIN, MAX_BODY_BYTES, REQUEST_ID_BITS } from "./constants";
import { moderate, type ModerationRules } from "./moderation";
import { recordSubmission, withinRateLimit } from "./rate-limit";
import { REJECT_REASON_TEXT, type RejectReason } from "./reject-reason";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";
import { isActive } from "./status";
import type { CryptoPort, RequestRecord2, RequestState, RequestSubmission, SubmitResponse } from "./types";

export interface SubmitContext {
  /** Server Station_Time at receipt (Req 1.2). */
  stationTime: number;
  crypto: CryptoPort;
  /** Raw caller address; only its keyed hash is used and stored (Req 10.4). */
  networkAddress: string;
  moderation: ModerationRules;
  playlist: Playlist;
  licenses: LicenseIndex;
  /** The station's blocks: a request must name a track of the block on air at `stationTime`. */
  blockConfig: BlockConfig;
  /** Show labels by block id, to name the show an off_block track airs in. */
  showLabels?: ShowLabels;
}

export type ParsedSubmission =
  | { ok: true; submission: RequestSubmission }
  | { ok: false; reason: "malformed_request"; listenerToken?: string; trackFile?: string };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const validToken = (t: unknown): t is string =>
  typeof t === "string" && t.length >= LISTENER_TOKEN_MIN && t.length <= LISTENER_TOKEN_MAX && t.trim() === t;

export function utf8Length(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** Validate a raw body (Req 1.4, 1.6). The token is kept when present so a rejection can be stored. */
export function parseSubmission(rawBody: unknown): ParsedSubmission {
  if (typeof rawBody !== "string" || utf8Length(rawBody) > MAX_BODY_BYTES) return { ok: false, reason: "malformed_request" };
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "malformed_request" };
  }
  if (!isObj(json)) return { ok: false, reason: "malformed_request" };
  const { trackFile, displayName, dedication, listenerToken } = json;
  const token = validToken(listenerToken) ? listenerToken : undefined;
  const fail: ParsedSubmission = {
    ok: false,
    reason: "malformed_request",
    ...(token ? { listenerToken: token } : {}),
    ...(typeof trackFile === "string" ? { trackFile } : {}),
  };
  if (!token || typeof trackFile !== "string" || typeof displayName !== "string") return fail;
  if (dedication !== undefined && typeof dedication !== "string") return fail;
  return { ok: true, submission: { trackFile, displayName, dedication: dedication ?? "", listenerToken: token } };
}

export const listenerKeyOf = (crypto: CryptoPort, token: string) => crypto.keyedHash(`listener:${token}`);
export const networkKeyOf = (crypto: CryptoPort, address: string) => crypto.keyedHash(`network:${address}`);

function activeCount(state: RequestState, t: number, rules: RequestRules, listenerKey?: string): number {
  let n = 0;
  for (const r of Object.values(state.records)) {
    if (listenerKey !== undefined && r.listenerKey !== listenerKey) continue;
    if (isActive(r, state.airLog, t, rules)) n++;
  }
  return n;
}

/**
 * Validate, rate-limit, one-active-request check, moderate, catalog check, current-block check, queue capacity,
 * then store a `queued` record. A rejected submission is stored as a `rejected` record only
 * when a Listener_Token was present (Req 1.5). The raw token and address never enter state.
 */
export function submitRequest(
  state: RequestState,
  rawBody: unknown,
  ctx: SubmitContext,
  rules: RequestRules = DEFAULT_REQUEST_RULES,
): { state: RequestState; response: SubmitResponse } {
  const t = ctx.stationTime;
  const parsed = parseSubmission(rawBody);
  const networkKey = networkKeyOf(ctx.crypto, ctx.networkAddress);

  const reject = (s: RequestState, reason: RejectReason, token: string | undefined, trackFile: string, airsIn?: string) => {
    const response: SubmitResponse = { status: "rejected", reason, reasonText: REJECT_REASON_TEXT[reason], ...(airsIn ? { airsIn } : {}) };
    if (!token) return { state: s, response };
    const record: RequestRecord2 = {
      requestId: ctx.crypto.randomId(REQUEST_ID_BITS),
      listenerKey: listenerKeyOf(ctx.crypto, token),
      networkKey,
      trackFile,
      displayName: "",
      dedication: "",
      submittedMs: t,
      rejectReason: reason,
    };
    return { state: { ...s, records: { ...s.records, [record.requestId]: record } }, response: { requestId: record.requestId, ...response } };
  };

  if (!parsed.ok) return reject(state, "malformed_request", parsed.listenerToken, parsed.trackFile ?? "");
  const sub = parsed.submission;
  const listenerKey = listenerKeyOf(ctx.crypto, sub.listenerToken);

  if (!withinRateLimit(state.counters, listenerKey, networkKey, t, rules)) return reject(state, "rate_limited", sub.listenerToken, sub.trackFile);
  // Counted from here on, even if a later check rejects it (Req 4.4).
  const counted: RequestState = { ...state, counters: recordSubmission(state.counters, listenerKey, networkKey, t, rules) };

  if (activeCount(counted, t, rules, listenerKey) > 0) return reject(counted, "rate_limited", sub.listenerToken, sub.trackFile);
  const mod = moderate(sub.displayName, sub.dedication, ctx.moderation, rules);
  if (!mod.ok) return reject(counted, mod.reason, sub.listenerToken, sub.trackFile);
  if (!isRequestable(sub.trackFile, ctx.playlist, ctx.licenses)) return reject(counted, "not_in_catalog", sub.listenerToken, sub.trackFile);
  // Only slots of the track's own blocks can air it, so a request sent during another block would wait and expire.
  const airing = blocksAiring(sub.trackFile, ctx.playlist, ctx.licenses);
  const current = blockOnAir(t, ctx.blockConfig);
  if (current === undefined || !airing.includes(current)) {
    const labelled = airing.find((b) => ctx.showLabels && Object.hasOwn(ctx.showLabels, b));
    return reject(counted, "off_block", sub.listenerToken, sub.trackFile, labelled !== undefined ? ctx.showLabels![labelled] : undefined);
  }
  if (activeCount(counted, t, rules) >= rules.queueCapacity) return reject(counted, "queue_full", sub.listenerToken, sub.trackFile);

  const record: RequestRecord2 = {
    requestId: ctx.crypto.randomId(REQUEST_ID_BITS),
    listenerKey,
    networkKey,
    trackFile: sub.trackFile,
    displayName: mod.name,
    dedication: mod.dedication,
    submittedMs: t,
  };
  return {
    state: { ...counted, records: { ...counted.records, [record.requestId]: record } },
    response: { requestId: record.requestId, status: "queued" },
  };
}
