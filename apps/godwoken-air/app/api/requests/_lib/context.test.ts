import { describe, expect, it } from "vitest";
import { STORE_WRITE_RETRIES } from "@station/core/lib/requests/constants";
import { MemoryStore, type RequestStore } from "@station/core/lib/requests/store";
import type { RequestState } from "@station/core/lib/requests/types";
import { legacyRequestContent } from "@station/core/test/request-content";
import { createRequestHandlers } from "@station/core/lib/requests/server/handlers";
import { harness, newToken, post, submission } from "./test-harness";

/** A Memory_Store that refuses the first `n` writes with a version conflict. */
class FlakyStore implements RequestStore {
  readonly inner = new MemoryStore();
  saves = 0;
  constructor(private refusals: number) {}
  load() {
    return this.inner.load();
  }
  async save(next: RequestState, expected: number) {
    this.saves++;
    if (this.refusals > 0) {
      this.refusals--;
      return { ok: false as const, conflict: true as const };
    }
    return this.inner.save(next, expected);
  }
}

describe("Request_API context", () => {
  it("reloads and retries after a CAS conflict (Req 9.5)", async () => {
    const store = new FlakyStore(STORE_WRITE_RETRIES);
    const { h } = harness({ store });
    const res = await h.submit(post(submission(newToken())));
    expect(res.status).toBe(201);
    expect(store.saves).toBe(STORE_WRITE_RETRIES + 1);
    expect(Object.keys((await store.inner.load()).records)).toHaveLength(1);
  });

  it("answers retry-later and creates no record when every retry is refused (Req 9.6)", async () => {
    const store = new FlakyStore(STORE_WRITE_RETRIES + 1);
    const { h } = harness({ store });
    const res = await h.submit(post(submission(newToken())));
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe("retry_later");
    expect((await store.inner.load()).records).toEqual({});
  });

  it("warns when REQUESTS_HASH_SALT is missing and still works (Req 10.3)", async () => {
    const logs: string[] = [];
    const h = createRequestHandlers({ env: {}, log: (m) => logs.push(m), store: new MemoryStore(), content: legacyRequestContent() });
    expect(logs.some((l) => l.includes("REQUESTS_HASH_SALT") && l.includes("reset on restart"))).toBe(true);
    expect((await h.submit(post(submission(newToken())))).status).toBe(201);
  });

  it("logs ids, statuses and codes but never names, dedications, tokens or addresses (Req 10.4, 10.5)", async () => {
    const { h, logs, setTime, now } = harness();
    const token = newToken();
    const name = "Velvet Moth";
    const dedication = "for the lighthouse keeper";
    await h.submit(post(submission(token, { displayName: name, dedication }), "203.0.113.77"));
    await h.submit(post(submission(token, { displayName: name, dedication }), "203.0.113.77"));
    await h.submit(post(submission(newToken(), { displayName: "Spotify" }), "203.0.113.78"));
    setTime(now() + 1000);
    await h.airLog();
    const all = logs.join("\n");
    expect(all).toMatch(/queued/);
    expect(all).toMatch(/rate_limited/);
    expect(all).toMatch(/scheduled/);
    for (const secret of [name, dedication, token, "203.0.113.77", "203.0.113.78", "Spotify"]) expect(all).not.toContain(secret);
  });
});
