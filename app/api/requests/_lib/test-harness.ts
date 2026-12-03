// Test-only harness for the Request_API handlers: injected clock, Memory_Store, captured logs.
import { MemoryStore, type RequestStore } from "@station/core/lib/requests/store";
import { createRequestHandlers, LISTENER_TOKEN_HEADER, type HandlerDeps } from "./context";

/** 20:00 UTC: evening programme, three hours before the committed late-night window. */
export const T0 = Date.UTC(2026, 11, 3, 20, 0);
export const EVENING_TRACK = "public/audio/music/placeholder-evening-01.wav";
export const SALT = "test-salt-not-secret";

export function harness(over: Partial<HandlerDeps> = {}) {
  let t = T0;
  const logs: string[] = [];
  const store: RequestStore = over.store ?? new MemoryStore();
  const h = createRequestHandlers({ env: { REQUESTS_HASH_SALT: SALT }, now: () => t, log: (m) => logs.push(m), ...over, store });
  return {
    h,
    logs,
    store,
    setTime: (ms: number) => void (t = ms),
    now: () => t,
  };
}

let tokenCounter = 0;
export const newToken = () => `listener-token-${String(++tokenCounter).padStart(6, "0")}-abcdef`;

export function post(body: unknown, ip = "198.51.100.7"): Request {
  return new Request("http://localhost/api/requests", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function statusRequest(token?: string): Request {
  return new Request("http://localhost/api/requests/x", { headers: token ? { [LISTENER_TOKEN_HEADER]: token } : {} });
}

export const submission = (token: string, over: Record<string, unknown> = {}) => ({
  trackFile: EVENING_TRACK,
  displayName: "Night Owl",
  dedication: "for the late shift",
  listenerToken: token,
  ...over,
});
