// Request-line data types. Broadcast-engine and ai-dj-tts types are imported, never redefined.
import type { RequestRecord } from "../dj/types";
import type { BlockId, Schedule } from "../scheduler/types";
import type { RejectReason } from "./reject-reason";

export type { BlockId, RejectReason, RequestRecord, Schedule };

/** Stored request. The composer input is the subset built by `toComposerRecord`. */
export interface RequestRecord2 {
  /** At least 96 random bits, URL-safe (Req 1.3). */
  requestId: string;
  /** Keyed hash of the Listener_Token. */
  listenerKey: string;
  /** Keyed hash of the caller's network address. */
  networkKey: string;
  trackFile: string;
  /** Moderated and normalized; "" for records rejected at submission. */
  displayName: string;
  /** Moderated and normalized, may be "". */
  dedication: string;
  /** Server Station_Time at receipt (Req 1.2). */
  submittedMs: number;
  /** Set when rejected at submission or by the Request_Selector. */
  rejectReason?: RejectReason;
}

export interface AirAssignment {
  requestId: string;
  /** Air_Slot start = request-read start (Req 7.3). */
  airedMs: number;
  blockId: BlockId;
  personaId: string;
  readText: string;
  readDurationMs: number;
  trackFile: string;
  assignedMs: number;
}

/** Ordered by airedMs, then requestId. */
export interface AirLog {
  assignments: AirAssignment[];
}

export interface RateCounters {
  /** Namespaced key ("l:" listener, "n:" network) to ascending accept timestamps. */
  byKey: Record<string, number[]>;
}

export interface RequestState {
  version: number;
  /** By requestId. */
  records: Record<string, RequestRecord2>;
  airLog: AirLog;
  counters: RateCounters;
}

export type RequestStatus = "queued" | "scheduled" | "aired" | "rejected";

export interface StatusView {
  status: RequestStatus;
  /** Present iff rejected. */
  reason?: RejectReason;
  /** Present iff scheduled or aired. */
  airedMs?: number;
}

/** Hashing and id generation, injected so pure code never touches node:crypto. */
export interface CryptoPort {
  /** Keyed hash of value with the server salt. */
  keyedHash(value: string): string;
  /** URL-safe random id with at least `bits` of entropy. */
  randomId(bits: number): string;
}

export interface RequestSubmission {
  trackFile: string;
  displayName: string;
  /** Missing dedication becomes "" (Req 1.6). */
  dedication: string;
  listenerToken: string;
}

export interface SubmitResponse {
  requestId?: string;
  status: "queued" | "rejected";
  reason?: RejectReason;
  reasonText?: string;
  /** off_block only: the show label of the block the track airs in, when it has one. */
  airsIn?: string;
}

/** The four-field Request_Read_Composer input (ai-dj-tts `RequestRecord`). */
export function toComposerRecord(r: RequestRecord2): RequestRecord {
  return { requestId: r.requestId, displayName: r.displayName, dedication: r.dedication, trackFile: r.trackFile };
}
