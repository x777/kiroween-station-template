// Status_Function (Req 5). Reads only its arguments, so expiry holds with no API call.
import { REQUEST_TTL_MS } from "./constants";
import type { AirAssignment, AirLog, RequestRecord2, StatusView } from "./types";

export type { RequestStatus, StatusView } from "./types";

/**
 * The record's Air_Assignment. Only an assignment whose Aired_Time is no later than the
 * request's TTL counts: the Selector never produces any other, and ignoring one keeps the
 * terminal-state guarantee (Req 5.8) for any stored log.
 */
export function assignmentFor(record: RequestRecord2, airLog: AirLog): AirAssignment | undefined {
  const deadline = record.submittedMs + REQUEST_TTL_MS;
  return airLog.assignments.find((a) => a.requestId === record.requestId && Number.isFinite(a.airedMs) && a.airedMs <= deadline);
}

/**
 * Precedence: stored Reject_Reason, then Air_Assignment (`scheduled` before Aired_Time,
 * `aired` at or after), then `expired` at or after submission + TTL, else `queued`.
 */
export function statusOf(record: RequestRecord2, airLog: AirLog, stationTime: number): StatusView {
  if (record.rejectReason) return { status: "rejected", reason: record.rejectReason };
  const a = assignmentFor(record, airLog);
  if (a) return { status: stationTime < a.airedMs ? "scheduled" : "aired", airedMs: a.airedMs };
  if (stationTime >= record.submittedMs + REQUEST_TTL_MS) return { status: "rejected", reason: "expired" };
  return { status: "queued" };
}

/** Active_Request: `queued` or `scheduled`. */
export function isActive(record: RequestRecord2, airLog: AirLog, stationTime: number): boolean {
  const s = statusOf(record, airLog, stationTime).status;
  return s === "queued" || s === "scheduled";
}
