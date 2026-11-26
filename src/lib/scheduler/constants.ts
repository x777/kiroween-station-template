/** Dead-air bound N: no gap between playable items may exceed this (Req 5.1). */
export const DEAD_AIR_BOUND_MS = 2000;

/** How long a late-night item may run past the late-night window end (Req 7.6). */
export const LATE_NIGHT_OVERRUN_MS = 600000;

/** DJ segment length bounds, inclusive (Req 9.3). */
export const DJ_SEGMENT_MIN_MS = 8000;
export const DJ_SEGMENT_MAX_MS = 45000;

/** Seed every client and the server use for the base Schedule, so all compute the same programme. */
export const STATION_SEED = "godwoken-air";
