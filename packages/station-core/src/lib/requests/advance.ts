// Request_Advancer step (design "Request_Advancer"). Pure: the route handler does the CAS write.
// The selector and the rate counters follow the station's Request_Rules (station-template task 9.14).
import type { Schedule } from "../scheduler/types";
import { sortAssignments } from "./codec";
import { RECORD_TTL_MS } from "./constants";
import { pruneCounters } from "./rate-limit";
import type { RejectReason } from "./reject-reason";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";
import { selectRequests, type SelectorContext } from "./selector";
import type { AirAssignment, RequestRecord2, RequestState } from "./types";

export interface AdvanceResult {
  state: RequestState;
  newAssignments: AirAssignment[];
  rejections: { requestId: string; reason: RejectReason }[];
}

/**
 * Run the Request_Selector, append new assignments, store selector rejections on their
 * records, then delete records and assignments RECORD_TTL_MS after the later of submission
 * and Aired_Time (Req 9.7) and prune rate counters. The version is left to the store.
 */
export function advance(state: RequestState, baseSchedule: Schedule, stationTime: number, ctx: SelectorContext, rules: RequestRules = DEFAULT_REQUEST_RULES): AdvanceResult {
  const sel = selectRequests(
    {
      ...ctx,
      active: Object.values(state.records),
      airLog: state.airLog,
      baseSchedule,
      stationTime,
    },
    rules,
  );

  const records: Record<string, RequestRecord2> = { ...state.records };
  for (const rej of sel.rejections) {
    const r = records[rej.requestId];
    if (r && Object.hasOwn(records, rej.requestId)) records[rej.requestId] = { ...r, rejectReason: rej.reason };
  }
  let assignments = sortAssignments([...state.airLog.assignments, ...sel.assignments]);

  // 24-hour cleanup (Req 9.7).
  const airedById = new Map(assignments.map((a) => [a.requestId, a.airedMs]));
  const expired = (later: number) => later + RECORD_TTL_MS <= stationTime;
  const keptRecords: Record<string, RequestRecord2> = {};
  for (const [id, r] of Object.entries(records)) {
    if (!expired(Math.max(r.submittedMs, airedById.get(id) ?? r.submittedMs))) keptRecords[id] = r;
  }
  assignments = assignments.filter((a) => {
    const submitted = Object.hasOwn(records, a.requestId) ? records[a.requestId]!.submittedMs : a.airedMs;
    return !expired(Math.max(a.airedMs, submitted));
  });

  return {
    state: { ...state, records: keptRecords, airLog: { assignments }, counters: pruneCounters(state.counters, stationTime, rules) },
    newAssignments: sel.assignments,
    rejections: sel.rejections,
  };
}
