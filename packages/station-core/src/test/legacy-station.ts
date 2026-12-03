// The legacy station for tests (test-only helper; station-template Req 17.5): the frozen fixture config of Godwoken Air
// as it ran before the template migration (fixtures/legacy-station/station.config.ts). The core holds no station
// literal, so the baseline tests and the testing/ helpers take the values they assert from here, under the names the
// core constants had, and each such test changes only its import or context line.
import type { StationConfig } from "../lib/config/schema";
import { dialSpecOf, type DialSpec } from "../lib/radio/dial";
import legacyConfig from "./fixtures/legacy-station/station.config";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The legacy fixture config, deeply frozen so no test can change it for another. */
export const LEGACY_STATION_CONFIG: Readonly<StationConfig> = deepFreeze(legacyConfig);

/** A fresh, mutable copy of the legacy fixture config. */
export function legacyStationConfig(): StationConfig {
  return structuredClone(legacyConfig);
}

/** The legacy station name (was dj/constants.ts STATION_NAME): the one quoted phrase copy may hold besides mentions. */
export const STATION_NAME = LEGACY_STATION_CONFIG.identity.name;

/** The legacy scheduler seed (was scheduler/constants.ts STATION_SEED). */
export const STATION_SEED = LEGACY_STATION_CONFIG.seed;

/** The legacy FM dial as the dial functions take it: tenths of a MHz, 87.5 to 108.0 MHz, the station at 96.6 MHz. */
export const LEGACY_DIAL: DialSpec = Object.freeze(dialSpecOf(LEGACY_STATION_CONFIG.dial));

// The legacy dial under the names the radio constants had before station-template task 9.7.
export const DIAL_MIN_TENTHS = LEGACY_DIAL.min;
export const DIAL_MAX_TENTHS = LEGACY_DIAL.max;
export const DIAL_STEP_TENTHS = LEGACY_DIAL.step;
export const STATION_FREQUENCY_TENTHS = LEGACY_DIAL.station;
export const LOCK_ON_HALF_WIDTH_TENTHS = LEGACY_DIAL.lockOnHalfWidth;
