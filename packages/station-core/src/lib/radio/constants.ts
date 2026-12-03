// Radio_Model constants (retro-radio-ui design, `constants.ts`). Pure module: no React, Next.js or browser globals.
// A dial is stored as integers in its band unit so stepping is exact (no floating-point drift); its band, range,
// station frequency and lock-on range come from `dial` of the station config (station-template task 9.7, DialSpec).

/** The coarse dial step when a station config names none: ten fine steps, 1.0 MHz on an FM dial in tenths (Req 3.4). */
export const DIAL_PAGE_TENTHS = 10;

/** Longest time the radio may show "Joining" (Req 1.6, 6.9). */
export const JOINING_BOUND_MS = 5000;
/** Largest playback drift before the session seeks again (Req 4.6). */
export const DRIFT_TOLERANCE_MS = 1000;
/** Documented budget for dial and power switches (Req 1.5, 2.4, 2.5, 4.3). */
export const SWITCH_BUDGET_MS = 300;
/** Session tick interval. */
export const TICK_MS = 250;
/** Air_Log poll interval, at most 30000 ms (Req 12.3). */
export const AIR_LOG_POLL_MS = 20_000;
/** Tracked_Request status poll interval, at most 15000 ms (Req 11.7). */
export const REQUEST_STATUS_POLL_MS = 10_000;
/** Dead-air retry interval (Req 7.5). */
export const DEAD_AIR_RETRY_MS = 5000;
/** Clock resync while healthy and while degraded. */
export const CLOCK_RESYNC_MS = 300_000;
export const CLOCK_RESYNC_DEGRADED_MS = 30_000;
/** Preview clock lands this long before the late-night start (Req 13.1). */
export const DEBUG_JUMP_LEAD_MS = 30_000;
/** Longest Haunted_Message in characters (Req 8.3). */
export const HAUNTED_MESSAGE_MAX = 160;
/** Longest Ghost_Guide step text in characters (Req 9.6). */
export const GUIDE_STEP_MAX = 140;
export const STATION_DISPLAY_NAME = "Godwoken Air";
