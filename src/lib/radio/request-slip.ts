// Request_Slip model (Req 11.2, 11.4 to 11.10, 11.12 to 11.14, 11.16). Parses untrusted Request_API
// outcomes at the boundary and derives what the slip shows. Status and reason are echoed, never invented.
import { LISTENER_TOKEN_MAX, LISTENER_TOKEN_MIN } from "@station/core/lib/requests/constants";
import { REJECT_REASON_TEXT, isRejectReason, type RejectReason } from "@station/core/lib/requests/reject-reason";
import type { RequestStatus } from "@station/core/lib/requests/types";
import type { HauntedCode } from "./haunted-messages";

export type SlipResponse =
  | { kind: "submitted"; status: "queued"; requestId: string }
  | { kind: "submitted"; status: "rejected"; reason: RejectReason; requestId?: string }
  | { kind: "status"; status: RequestStatus; reason?: RejectReason; airedMs?: number; trackTitle: string; utcMs?: number }
  | { kind: "retry-later" }
  | { kind: "not-found" }
  | { kind: "network" };

const STATUSES: readonly RequestStatus[] = ["queued", "scheduled", "aired", "rejected"];
const isStatus = (x: unknown): x is RequestStatus => typeof x === "string" && (STATUSES as readonly string[]).includes(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const isRequestId = (x: unknown): x is string => typeof x === "string" && REQUEST_ID_RE.test(x);
const isTime = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const NETWORK: SlipResponse = { kind: "network" };

function isRetryLater(httpStatus: number, body: unknown): boolean {
  return httpStatus === 503 && isObj(body) && body.status === "retry_later";
}

/** POST /api/requests outcome. Unknown shapes → network. */
export function parseSubmitResponse(httpStatus: number, body: unknown): SlipResponse {
  if (isRetryLater(httpStatus, body)) return { kind: "retry-later" };
  if (!isObj(body)) return NETWORK;
  // A queued body carries no reason; one that does is not the documented shape (PBT find, Property 4).
  if ((httpStatus === 200 || httpStatus === 201) && body.status === "queued" && isRequestId(body.requestId) && body.reason === undefined) {
    return { kind: "submitted", status: "queued", requestId: body.requestId };
  }
  if (httpStatus >= 400 && httpStatus < 500 && body.status === "rejected" && isRejectReason(body.reason)) {
    if (body.requestId !== undefined && !isRequestId(body.requestId)) return NETWORK;
    return { kind: "submitted", status: "rejected", reason: body.reason, ...(isRequestId(body.requestId) ? { requestId: body.requestId } : {}) };
  }
  return NETWORK;
}

/** GET /api/requests/:id outcome. Unknown shapes → network. */
export function parseStatusResponse(httpStatus: number, body: unknown): SlipResponse {
  if (isRetryLater(httpStatus, body)) return { kind: "retry-later" };
  if (!isObj(body)) return NETWORK;
  if (httpStatus === 404 && body.status === "not_found") return { kind: "not-found" };
  if (httpStatus !== 200 || !isStatus(body.status) || !isRequestId(body.requestId)) return NETWORK;
  const status = body.status;
  const hasReason = body.reason !== undefined;
  if (status === "rejected" ? !isRejectReason(body.reason) : hasReason) return NETWORK;
  const track = body.track;
  if (!isObj(track) || typeof track.title !== "string") return NETWORK;
  if (body.airedMs !== undefined && !isTime(body.airedMs)) return NETWORK;
  if (status === "scheduled" && !isTime(body.airedMs)) return NETWORK;
  if (body.utcMs !== undefined && !isTime(body.utcMs)) return NETWORK;
  return {
    kind: "status",
    status,
    ...(status === "rejected" ? { reason: body.reason as RejectReason } : {}),
    ...(isTime(body.airedMs) ? { airedMs: body.airedMs } : {}),
    trackTitle: track.title,
    ...(isTime(body.utcMs) ? { utcMs: body.utcMs } : {}),
  };
}

export const SLIP_STATUS_TEXT: Readonly<Record<RequestStatus, string>> = Object.freeze({
  queued: "On the request board",
  scheduled: "Coming up",
  aired: "Read on air",
  rejected: "Sent back",
});

export interface SlipDisplay {
  status?: RequestStatus;
  reason?: RejectReason;
  statusText?: string;
  reasonText?: string;
  trackTitle?: string;
  /** Aired_Time, kept so minutes can be recomputed from Station_Time. */
  airedMs?: number;
  /** Scheduled only. */
  minutesUntil?: number;
  message?: HauntedCode;
  /** Keep the entered form values (network and retry-later, Req 11.12, 11.13). */
  keepForm: boolean;
  /** Forget the Tracked_Request (not-found, Req 11.14). */
  clearTracked: boolean;
  /** Keep polling: status is queued or scheduled (Req 11.7, 11.8). */
  poll: boolean;
}

/** Whole minutes until the Aired_Time, never negative (Req 11.10). */
export function minutesUntil(airedMs: number, stationNowMs: number): number {
  const m = Math.ceil((airedMs - stationNowMs) / 60_000);
  return Number.isFinite(m) && m > 0 ? m : 0;
}

function withStatus(
  status: RequestStatus | undefined,
  reason: RejectReason | undefined,
  airedMs: number | undefined,
  trackTitle: string | undefined,
  now: number,
): Omit<SlipDisplay, "keepForm" | "clearTracked" | "message"> {
  return {
    ...(status ? { status, statusText: SLIP_STATUS_TEXT[status] } : {}),
    ...(reason ? { reason, reasonText: REJECT_REASON_TEXT[reason] } : {}),
    ...(trackTitle !== undefined && trackTitle !== "" ? { trackTitle } : {}),
    ...(airedMs !== undefined ? { airedMs } : {}),
    ...(status === "scheduled" && airedMs !== undefined ? { minutesUntil: minutesUntil(airedMs, now) } : {}),
    poll: status === "queued" || status === "scheduled",
  };
}

export function slipDisplay(prev: SlipDisplay | undefined, r: SlipResponse, stationNowMs: number): SlipDisplay {
  switch (r.kind) {
    case "submitted":
      return { ...withStatus(r.status, r.status === "rejected" ? r.reason : undefined, undefined, prev?.trackTitle, stationNowMs), keepForm: false, clearTracked: false };
    case "status":
      return { ...withStatus(r.status, r.reason, r.airedMs, r.trackTitle || prev?.trackTitle, stationNowMs), keepForm: false, clearTracked: false };
    case "network":
    case "retry-later":
      return {
        ...withStatus(prev?.status, prev?.reason, prev?.airedMs, prev?.trackTitle, stationNowMs),
        message: r.kind === "network" ? "request-network" : "request-retry-later",
        keepForm: true,
        clearTracked: false,
      };
    case "not-found":
    default:
      return { message: "request-not-found", keepForm: false, clearTracked: true, poll: false };
  }
}

// ---------- Listener_Token ----------

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url without padding; 16 bytes → 22 characters (Req 11.4). */
export function encodeListenerToken(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    const n = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
    out += B64URL[(n >> 18) & 63]! + B64URL[(n >> 12) & 63]!;
    if (b1 !== undefined) out += B64URL[(n >> 6) & 63]!;
    if (b2 !== undefined) out += B64URL[n & 63]!;
  }
  return out;
}

/** A stored token is usable when it is printable ASCII with no whitespace, within the server's length bounds. */
export function isStoredTokenValid(t: unknown): t is string {
  return typeof t === "string" && t.length >= LISTENER_TOKEN_MIN && t.length <= LISTENER_TOKEN_MAX && /^[\x21-\x7e]+$/.test(t);
}

/** Characters (code points) left before the limit (Req 11.2). */
export function remaining(value: string, max: number): number {
  return Math.max(0, max - [...(value ?? "")].length);
}

// ---------- Tracked_Request storage ----------

export interface TrackedRequest {
  requestId: string;
  status: RequestStatus;
  reason?: RejectReason;
  trackTitle?: string;
  airedMs?: number;
}

/** Parse a stored Tracked_Request (JSON text); any mismatch drops the record. */
export function parseTrackedRequest(raw: unknown): TrackedRequest | undefined {
  if (typeof raw !== "string" || raw.length > 2048) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isObj(v) || !isRequestId(v.requestId) || !isStatus(v.status)) return undefined;
  if (v.reason !== undefined && !isRejectReason(v.reason)) return undefined;
  if (v.trackTitle !== undefined && (typeof v.trackTitle !== "string" || v.trackTitle.length > 200)) return undefined;
  if (v.airedMs !== undefined && !isTime(v.airedMs)) return undefined;
  return {
    requestId: v.requestId,
    status: v.status,
    ...(v.reason !== undefined ? { reason: v.reason as RejectReason } : {}),
    ...(v.trackTitle !== undefined ? { trackTitle: v.trackTitle as string } : {}),
    ...(v.airedMs !== undefined ? { airedMs: v.airedMs as number } : {}),
  };
}

/** Only the Request_Id and API display fields are stored: no token, name or dedication. */
export function serializeTrackedRequest(t: TrackedRequest): string {
  return JSON.stringify({
    requestId: t.requestId,
    status: t.status,
    ...(t.reason ? { reason: t.reason } : {}),
    ...(t.trackTitle ? { trackTitle: t.trackTitle } : {}),
    ...(t.airedMs !== undefined ? { airedMs: t.airedMs } : {}),
  });
}
