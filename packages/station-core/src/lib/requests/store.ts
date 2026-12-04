// Request_Store interface, Memory_Store and Store_Factory (Req 9.1 to 9.4, 9.11).
import type { RequestState } from "./types";
import { UpstashStore, connectUpstash, type UpstashClient } from "./upstash-store";

export type SaveResult = { ok: true } | { ok: false; conflict: true };

export interface RequestStore {
  load(): Promise<RequestState>;
  /** Compare-and-set: succeeds only if expectedVersion equals the stored version; bumps the version (Req 9.4). */
  save(next: RequestState, expectedVersion: number): Promise<SaveResult>;
}

export function emptyState(): RequestState {
  return { version: 0, records: {}, airLog: { assignments: [] }, counters: { byKey: {} } };
}

const copy = (s: RequestState): RequestState => structuredClone(s);

/** In-process store for local development and tests. Callers only ever see copies. */
export class MemoryStore implements RequestStore {
  private state: RequestState;

  constructor(initial?: RequestState) {
    this.state = copy(initial ?? emptyState());
  }

  async load(): Promise<RequestState> {
    return copy(this.state);
  }

  async save(next: RequestState, expectedVersion: number): Promise<SaveResult> {
    if (expectedVersion !== this.state.version) return { ok: false, conflict: true };
    this.state = { ...copy(next), version: this.state.version + 1 };
    return { ok: true };
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/** Where the Upstash REST credentials may be, in order: the Vercel integration's names, then Upstash's own. */
const UPSTASH_VARS = [
  ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
  ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
] as const;

function upstashStore(env: Env, log: (m: string) => void, connect: (url: string, token: string) => UpstashClient): RequestStore | undefined {
  const value = (name: string) => (env[name] ?? "").trim();
  const vars = UPSTASH_VARS.find(([url, token]) => value(url) !== "" && value(token) !== "");
  if (!vars) {
    log(
      "[requests] REQUEST_STORE=upstash but no Upstash REST URL/token found (set KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN); using the in-memory store.",
    );
    return undefined;
  }
  const [url, token] = vars;
  try {
    return new UpstashStore(connect(value(url), value(token)), value("REQUEST_STORE_PREFIX") || undefined);
  } catch {
    // The client refuses a malformed URL with an error that quotes it, so that error is never logged.
    log(`[requests] REQUEST_STORE=upstash but ${url} is not a valid https URL; using the in-memory store.`);
    return undefined;
  }
}

/**
 * The single place that constructs a concrete Request_Store (Req 9.1): the Upstash_Store for "upstash", else the
 * Memory_Store. An unknown value or missing credentials fall back to the Memory_Store with a warning that names the
 * value or the variables and nothing else (Req 9.2, 9.3). `connect` is replaced only in tests.
 */
export function createRequestStore(env: Env, log: (m: string) => void, connect: (url: string, token: string) => UpstashClient = connectUpstash): RequestStore {
  const name = (env.REQUEST_STORE ?? "").trim();
  if (name === "upstash") return upstashStore(env, log, connect) ?? new MemoryStore();
  if (name !== "" && name !== "memory") {
    log(`[requests] REQUEST_STORE="${name}" is not a known request store; using the in-memory store.`);
  }
  return new MemoryStore();
}
