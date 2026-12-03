// Request_Codec (Req 9.8 to 9.10): JSON parse and serialize for Request_Records and the Air_Log.
import type { BlockId } from "@station/core/lib/scheduler/types";
import { isRejectReason } from "./reject-reason";
import type { AirAssignment, AirLog, RequestRecord2 } from "./types";

export class RequestParseError extends Error {
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(field ? `${field}: ${message}` : message);
    this.name = "RequestParseError";
    if (field !== undefined) this.field = field;
  }
}

const BLOCK_IDS: readonly BlockId[] = ["evening", "late-night"];
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch (e) {
    throw new RequestParseError(`invalid JSON (${(e as Error).message})`);
  }
}

function str(o: Record<string, unknown>, key: string, path: string, nonEmpty = false): string {
  const v = o[key];
  if (typeof v !== "string") throw new RequestParseError("must be a string", path);
  if (nonEmpty && v === "") throw new RequestParseError("must be a non-empty string", path);
  return v;
}

function int(o: Record<string, unknown>, key: string, path: string, positive = false): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new RequestParseError("must be an integer", path);
  if (positive && v <= 0) throw new RequestParseError("must be a positive integer", path);
  return v;
}

function recordFrom(o: unknown, prefix = ""): RequestRecord2 {
  if (!isObj(o)) throw new RequestParseError("must be an object", prefix || undefined);
  const p = (k: string) => `${prefix}${k}`;
  const r: RequestRecord2 = {
    requestId: str(o, "requestId", p("requestId"), true),
    listenerKey: str(o, "listenerKey", p("listenerKey")),
    networkKey: str(o, "networkKey", p("networkKey")),
    trackFile: str(o, "trackFile", p("trackFile")),
    displayName: str(o, "displayName", p("displayName")),
    dedication: str(o, "dedication", p("dedication")),
    submittedMs: int(o, "submittedMs", p("submittedMs")),
  };
  if (o.rejectReason !== undefined) {
    if (!isRejectReason(o.rejectReason)) throw new RequestParseError("unknown Reject_Reason", p("rejectReason"));
    r.rejectReason = o.rejectReason;
  }
  return r;
}

function assignmentFrom(o: unknown, i: number): AirAssignment {
  const prefix = `assignments[${i}]`;
  if (!isObj(o)) throw new RequestParseError("must be an object", prefix);
  const p = (k: string) => `${prefix}.${k}`;
  const blockId = o.blockId;
  if (typeof blockId !== "string" || !(BLOCK_IDS as readonly string[]).includes(blockId)) {
    throw new RequestParseError("unknown block id", p("blockId"));
  }
  return {
    requestId: str(o, "requestId", p("requestId"), true),
    airedMs: int(o, "airedMs", p("airedMs")),
    blockId: blockId as BlockId,
    personaId: str(o, "personaId", p("personaId"), true),
    readText: str(o, "readText", p("readText"), true),
    readDurationMs: int(o, "readDurationMs", p("readDurationMs"), true),
    trackFile: str(o, "trackFile", p("trackFile"), true),
    assignedMs: int(o, "assignedMs", p("assignedMs")),
  };
}

export function parseRequestRecord(json: string): RequestRecord2 {
  return recordFrom(parseJson(json));
}

/** Stable key order; rejectReason only when present. */
export function serializeRequestRecord(r: RequestRecord2): string {
  return JSON.stringify({
    requestId: r.requestId,
    listenerKey: r.listenerKey,
    networkKey: r.networkKey,
    trackFile: r.trackFile,
    displayName: r.displayName,
    dedication: r.dedication,
    submittedMs: r.submittedMs,
    ...(r.rejectReason !== undefined ? { rejectReason: r.rejectReason } : {}),
  });
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Total order: airedMs, then requestId, then content (so duplicates sort the same in any input order). */
export const compareAssignments = (a: AirAssignment, b: AirAssignment): number =>
  a.airedMs - b.airedMs || cmp(a.requestId, b.requestId) || cmp(JSON.stringify(assignmentJson(a)), JSON.stringify(assignmentJson(b)));

export function sortAssignments(list: readonly AirAssignment[]): AirAssignment[] {
  return [...list].sort(compareAssignments);
}

export function parseAirLog(json: string): AirLog {
  const o = parseJson(json);
  if (!isObj(o)) throw new RequestParseError("must be an object with `assignments`");
  if (!Array.isArray(o.assignments)) throw new RequestParseError("must be an array", "assignments");
  return { assignments: sortAssignments(o.assignments.map(assignmentFrom)) };
}

const assignmentJson = (a: AirAssignment) => ({
  requestId: a.requestId,
  airedMs: a.airedMs,
  blockId: a.blockId,
  personaId: a.personaId,
  readText: a.readText,
  readDurationMs: a.readDurationMs,
  trackFile: a.trackFile,
  assignedMs: a.assignedMs,
});

/** Only Air_Assignment fields, sorted by airedMs then requestId. */
export function serializeAirLog(log: AirLog): string {
  return JSON.stringify({ assignments: sortAssignments(log.assignments).map(assignmentJson) });
}

/** A copy of an assignment with exactly the Air_Assignment fields (no extra keys leak). */
export const pickAssignment = (a: AirAssignment): AirAssignment => assignmentJson(a);
