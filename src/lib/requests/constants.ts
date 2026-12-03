// Request-line constants (listener-requests design, "New constants").
// Broadcast constants are re-exported from the scheduler, never copied.
export { DEAD_AIR_BOUND_MS, DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, LATE_NIGHT_OVERRUN_MS } from "@station/core/lib/scheduler/constants";

/** Maximum characters (code points) in a moderated display name (Req 3.3). */
export const DISPLAY_NAME_MAX = 32;
/** Maximum characters (code points) in a moderated dedication (Req 3.4). */
export const DEDICATION_MAX = 200;
/** A request is terminal this long after submission (Req 5.5). */
export const REQUEST_TTL_MS = 1_800_000;
/** Minimum time between assignment and the Air_Slot start (Req 6.2). */
export const AIR_LEAD_MS = 90_000;
/** Accepted submissions per Listener_Key per window (Req 4.5). */
export const RATE_LIMIT_COUNT = 3;
/** Accepted submissions per Network_Key per window (Req 4.1). */
export const NETWORK_RATE_LIMIT_COUNT = 10;
/** Rolling rate-limit window (Req 4.5). */
export const RATE_LIMIT_WINDOW_MS = 3_600_000;
/** Maximum Active_Requests station-wide (Req 4.6). */
export const QUEUE_CAPACITY = 20;
/** Air_Log entries are published while their slot ended less than this long ago (Req 7.1). */
export const AIR_LOG_RETENTION_MS = 3_600_000;
/** Records and assignments are deleted this long after submission or Aired_Time (Req 9.7). */
export const RECORD_TTL_MS = 86_400_000;
/** Largest accepted submission body in bytes (Req 1.4). */
export const MAX_BODY_BYTES = 2048;
/** Retries after a compare-and-set conflict (Req 9.5). */
export const STORE_WRITE_RETRIES = 3;
/** Listener_Token length bounds in characters; outside them the token counts as missing (Req 1.4). */
export const LISTENER_TOKEN_MIN = 16;
export const LISTENER_TOKEN_MAX = 256;
/** Request_Id entropy (Req 1.3 asks for at least 96 bits). */
export const REQUEST_ID_BITS = 128;
