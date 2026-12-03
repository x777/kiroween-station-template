// Request_Rules (station-template design, "Request rules"; Req 2.5, 3.10, 8.1 to 8.3): the request line's limits and
// cadence as one object. DEFAULT_REQUEST_RULES holds today's values, taken from the DISPLAY_NAME_MAX to QUEUE_CAPACITY
// constants, so every pure request function keeps its behaviour when no rules are passed. A station's `requests`
// section overrides any limit it names, and its cadence (station-wide, or per block through blocks[].requestCadence)
// caps the request reads of each block occurrence; without one the reads are unbounded, as before.
import type { BlockGridEntry, RequestRulesConfig } from "../config/schema";
import {
  AIR_LEAD_MS,
  DEDICATION_MAX,
  DISPLAY_NAME_MAX,
  NETWORK_RATE_LIMIT_COUNT,
  QUEUE_CAPACITY,
  RATE_LIMIT_COUNT,
  RATE_LIMIT_WINDOW_MS,
  REQUEST_TTL_MS,
} from "./constants";

export interface RequestRules {
  /** Longest moderated display name, in code points (Req 3.3). */
  displayNameMax: number;
  /** Longest moderated dedication, in code points (Req 3.4). */
  dedicationMax: number;
  /** A request is terminal this long after submission (Req 5.5). */
  ttlMs: number;
  /** Least time between assignment and the Air_Slot start (Req 6.2). */
  airLeadMs: number;
  /** Submissions per Listener_Key that pass the rate limit per window (Req 4.5). */
  perListener: number;
  /** Submissions per Network_Key that pass the rate limit per window (Req 4.1). */
  perNetwork: number;
  /** The rolling rate-limit window (Req 4.5). */
  windowMs: number;
  /** Most Active_Requests station-wide (Req 4.6). */
  queueCapacity: number;
  /** Request reads per block occurrence for a block that names none; absent means unbounded. */
  cadence?: number;
  /** Request reads per occurrence of a block, by block id (blocks[].requestCadence); wins over `cadence`. */
  blockCadence?: Readonly<Record<string, number>>;
}

/** Today's request line: the limits of requests/constants.ts and no cadence cap. */
export const DEFAULT_REQUEST_RULES: Readonly<RequestRules> = Object.freeze({
  displayNameMax: DISPLAY_NAME_MAX,
  dedicationMax: DEDICATION_MAX,
  ttlMs: REQUEST_TTL_MS,
  airLeadMs: AIR_LEAD_MS,
  perListener: RATE_LIMIT_COUNT,
  perNetwork: NETWORK_RATE_LIMIT_COUNT,
  windowMs: RATE_LIMIT_WINDOW_MS,
  queueCapacity: QUEUE_CAPACITY,
});

/** The limit keys of RequestRules, which a station's requests.limits may name. */
export const REQUEST_LIMIT_KEYS = ["displayNameMax", "dedicationMax", "ttlMs", "airLeadMs", "perListener", "perNetwork", "windowMs", "queueCapacity"] as const;

/**
 * A station's rules: every limit its requests.limits names over the default, its requests.cadence, and each block's
 * requestCadence (Req 8.3). Reads a validated config, whose limits and cadences are positive whole numbers.
 */
export function requestRulesOf(config: { requests: RequestRulesConfig; blocks: readonly Pick<BlockGridEntry, "id" | "requestCadence">[] }): RequestRules {
  const rules: RequestRules = { ...DEFAULT_REQUEST_RULES };
  const limits = config.requests.limits ?? {};
  for (const key of REQUEST_LIMIT_KEYS) {
    const value = limits[key];
    if (value !== undefined) rules[key] = value;
  }
  if (config.requests.cadence !== undefined) rules.cadence = config.requests.cadence;
  const perBlock = config.blocks.filter((b) => b.requestCadence !== undefined);
  if (perBlock.length > 0) rules.blockCadence = Object.freeze(Object.fromEntries(perBlock.map((b) => [b.id, b.requestCadence!])));
  return Object.freeze(rules);
}

/** Request reads allowed per occurrence of a block: its own cadence, else the station's; undefined is unbounded. */
export function cadenceFor(rules: RequestRules, blockId: string): number | undefined {
  if (rules.blockCadence && Object.hasOwn(rules.blockCadence, blockId)) return rules.blockCadence[blockId];
  return rules.cadence;
}
