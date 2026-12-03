// Status_Function (Req 5). Reads only its arguments, so expiry holds with no API call. The TTL is the station's
// Request_Rules ttlMs (station-template task 9.14), today's by default.
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";
import type { AirAssignment, AirLog, RequestRecord2, StatusView } from "./types";

export type { RequestStatus, StatusView } from "./types";

/**
 * The record's Air_Assignment. Only an assignment whose Aired_Time is no later than the
 * request's TTL counts: the Selector never produces any other, and ignoring one keeps the
 * terminal-state guarantee (Req 5.8) for any stored log.
 */
export function assignmentFor(record: RequestRecord2, airLog: AirLog, rules: RequestRules = DEFAULT_REQUEST_RULES): AirAssignment | undefined {
  const deadline = record.submittedMs + rules.ttlMs;
  return airLog.assignments.find((a) => a.requestId === record.requestId && Number.isFinite(a.airedMs) && a.airedMs <= deadline);
}

/**
 * Precedence: stored Reject_Reason, then Air_Assignment (`scheduled` before Aired_Time,
 * `aired` at or after), then `expired` at or after submission + TTL, else `queued`.
 */
export function statusOf(record: RequestRecord2, airLog: AirLog, stationTime: number, rules: RequestRules = DEFAULT_REQUEST_RULES): StatusView {
  if (record.rejectReason) return { status: "rejected", reason: record.rejectReason };
  const a = assignmentFor(record, airLog, rules);
  if (a) return { status: stationTime < a.airedMs ? "scheduled" : "aired", airedMs: a.airedMs };
  if (stationTime >= record.submittedMs + rules.ttlMs) return { status: "rejected", reason: "expired" };
  return { status: "queued" };
}

/** Active_Request: `queued` or `scheduled`. */
export function isActive(record: RequestRecord2, airLog: AirLog, stationTime: number, rules: RequestRules = DEFAULT_REQUEST_RULES): boolean {
  const s = statusOf(record, airLog, stationTime, rules).status;
  return s === "queued" || s === "scheduled";
}
