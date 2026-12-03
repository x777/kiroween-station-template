// Request_Store interface, Memory_Store and Store_Factory (Req 9.1 to 9.4, 9.11).
import type { RequestState } from "./types";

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

/**
 * The single place that constructs a concrete Request_Store (Req 9.1). Only the Memory_Store
 * exists until the deploy host is chosen (Req 9.11); any other value falls back to it with a
 * warning that names the value and nothing else (Req 9.2, 9.3).
 */
export function createRequestStore(env: Readonly<Record<string, string | undefined>>, log: (m: string) => void): RequestStore {
  const name = (env.REQUEST_STORE ?? "").trim();
  if (name !== "" && name !== "memory") {
    log(`[requests] REQUEST_STORE="${name}" is not a known request store; using the in-memory store.`);
  }
  return new MemoryStore();
}
