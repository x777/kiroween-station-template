// Upstash_Store: the hosted Request_Store, on Upstash Redis over REST (Req 9.4, 9.11).
import { Redis } from "@upstash/redis";
import { emptyState, type RequestStore, type SaveResult } from "./store";
import type { RequestState } from "./types";

/** The part of the Upstash client the store needs, so tests can pass a fake. */
export interface UpstashClient {
  /** The stored value, which the Upstash client may already have parsed from JSON; null when there is none. */
  get(key: string): Promise<unknown>;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
}

/**
 * Compare-and-set in one atomic step. KEYS[1] is the state; ARGV is the expected version, then the new state.
 * State and version share one key, so they cannot drift apart. `save` always writes the version first, which lets the
 * script read it without parsing the document.
 */
export const CAS_SCRIPT = `
local stored = redis.call("GET", KEYS[1])
local version = "0"
if stored then
  version = string.match(stored, '^{"version":(%d+)[,}]')
  if not version then return redis.error_reply("ERR the stored request state is malformed") end
end
if version ~= ARGV[1] then return 0 end
redis.call("SET", KEYS[1], ARGV[2])
return 1
`;

export const DEFAULT_PREFIX = "station";

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function isState(x: unknown): x is RequestState {
  return (
    isObj(x) &&
    Number.isSafeInteger(x.version) &&
    (x.version as number) >= 0 &&
    isObj(x.records) &&
    isObj(x.airLog) &&
    Array.isArray(x.airLog.assignments) &&
    isObj(x.counters) &&
    isObj(x.counters.byKey)
  );
}

function parse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

/** The client's errors can quote the database host or the whole command, listeners' text included. Keep only the server's reason. */
function storeError(action: string, e: unknown): Error {
  const reason = e instanceof Error && e.name === "UpstashError" ? e.message.split(", command was:")[0] : "no usable answer";
  return new Error(`[requests] Upstash could not ${action} the request state: ${reason}`);
}

/** Keeps the one RequestState document in Redis, with the Memory_Store's semantics. */
export class UpstashStore implements RequestStore {
  readonly key: string;

  constructor(
    private readonly client: UpstashClient,
    prefix: string = DEFAULT_PREFIX,
  ) {
    this.key = `station:requests:${prefix}:state`;
  }

  async load(): Promise<RequestState> {
    const value = await this.client.get(this.key).catch((e: unknown) => {
      throw storeError("read", e);
    });
    if (value === null || value === undefined) return emptyState();
    const state = typeof value === "string" ? parse(value) : structuredClone(value);
    if (!isState(state)) throw new Error(`[requests] the request state stored under "${this.key}" is malformed; repair or delete that key`);
    return state;
  }

  async save(next: RequestState, expectedVersion: number): Promise<SaveResult> {
    const { records, airLog, counters } = next;
    const json = JSON.stringify({ version: expectedVersion + 1, records, airLog, counters });
    const saved = await this.client.eval(CAS_SCRIPT, [this.key], [String(expectedVersion), json]).catch((e: unknown) => {
      throw storeError("save", e);
    });
    return Number(saved) === 1 ? { ok: true } : { ok: false, conflict: true };
  }
}

/**
 * The real client. Its own retries are off: a save sent again after a lost answer would meet its own write, look like a
 * conflict, and make the caller apply the same request twice. Reads are safe to repeat, so they get a second try.
 */
export function connectUpstash(url: string, token: string): UpstashClient {
  const redis = new Redis({ url, token, retry: false });
  return {
    get: (key) => redis.get(key).catch(() => redis.get(key)),
    eval: (script, keys, args) => redis.eval(script, keys, args),
  };
}
