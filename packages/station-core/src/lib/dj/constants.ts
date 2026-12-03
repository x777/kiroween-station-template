// DJ + TTS constants (design decision 4). Segment bounds and the dead-air bound are
// re-exported from the scheduler, never copied.
import { DEAD_AIR_BOUND_MS, DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "../scheduler/constants";

export { DEAD_AIR_BOUND_MS, DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS };

/** Speaking rate used for Estimated_Duration (400 ms per word). */
export const SPEECH_WORDS_PER_MINUTE = 150;
/** Network LlmProvider timeout (Req 2.7). */
export const LLM_TIMEOUT_MS = 20_000;
/** Minimum time between the starts of two network LLM calls (Req 2.8). */
export const LLM_MIN_INTERVAL_MS = 1_000;
/** TtsProvider timeout (Req 8.1). */
export const TTS_TIMEOUT_MS = 60_000;
/** Over-length retries per segment (Req 7.3). */
export const LENGTH_RETRY_LIMIT = 2;
/** Word-count factor per over-length retry (Req 7.3). */
export const LENGTH_RETRY_WORD_FACTOR = 0.75;

const MS_PER_WORD = 60_000 / SPEECH_WORDS_PER_MINUTE;
/** Fewest words whose Estimated_Duration reaches DJ_SEGMENT_MIN_MS (20). */
export const MIN_WORDS_FOR_SEGMENT = Math.ceil(DJ_SEGMENT_MIN_MS / MS_PER_WORD);
/** Most words whose Estimated_Duration stays within DJ_SEGMENT_MAX_MS (112). */
export const MAX_WORDS_FOR_SEGMENT = Math.floor(DJ_SEGMENT_MAX_MS / MS_PER_WORD);

// The station name is not a core constant: it comes from identity.name of the station config, through
// ContentRules.stationName (station-template Req 2.1, 2.3).
