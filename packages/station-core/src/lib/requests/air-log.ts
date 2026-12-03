// Public Air_Log view (Req 7.1, 7.2): assignment fields and server time only.
import type { Playlist } from "../scheduler/types";
import { pickAssignment, sortAssignments } from "./codec";
import { AIR_LOG_RETENTION_MS } from "./constants";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";
import { assignmentFor } from "./status";
import type { AirAssignment, RequestState } from "./types";

export interface AirLogResponse {
  utcMs: number;
  assignments: AirAssignment[];
}

/** Longest playlist duration for the file (the slot cannot end later than that). */
function trackMs(file: string, playlist: Playlist): number {
  let ms = 0;
  for (const e of playlist.entries) if (e && e.file === file && Number.isInteger(e.durationMs)) ms = Math.max(ms, e.durationMs);
  return ms;
}

/** Slot end = Aired_Time + read duration + track duration. */
export function slotEndMs(a: AirAssignment, playlist: Playlist): number {
  return a.airedMs + a.readDurationMs + trackMs(a.trackFile, playlist);
}

/**
 * Assignments whose slot ends at or after stationTime - AIR_LOG_RETENTION_MS. Each entry is
 * rebuilt with exactly the Air_Assignment fields, so no key, token or rejected record leaks.
 * An assignment the Status_Function ignores, one aired after its record's TTL under the station's Request_Rules
 * (station-template task 9.14), is not published either, so the air agrees with the request's status. The
 * Request_Selector never makes such an assignment under the same rules.
 */
export function airLogView(state: RequestState, stationTime: number, playlist: Playlist, rules: RequestRules = DEFAULT_REQUEST_RULES): AirLogResponse {
  const from = stationTime - AIR_LOG_RETENTION_MS;
  const counts = (a: AirAssignment) => {
    const record = Object.hasOwn(state.records, a.requestId) ? state.records[a.requestId] : undefined;
    return !record || assignmentFor(record, { assignments: [a] }, rules) !== undefined;
  };
  return {
    utcMs: stationTime,
    assignments: sortAssignments(state.airLog.assignments.filter((a) => slotEndMs(a, playlist) >= from && counts(a))).map(pickAssignment),
  };
}
