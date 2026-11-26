import { describe, expect, it } from "vitest";
import { MemoryStore, createRequestStore, emptyState } from "./store";

describe("Store_Factory (Req 9.2, 9.3)", () => {
  it.each([[{}], [{ REQUEST_STORE: "memory" }], [{ REQUEST_STORE: "  " }]])("returns the Memory_Store with no warning for %j", (env) => {
    const logs: string[] = [];
    expect(createRequestStore(env, (m) => logs.push(m))).toBeInstanceOf(MemoryStore);
    expect(logs).toEqual([]);
  });

  it("falls back to the Memory_Store for an unknown value and names only that value", () => {
    const logs: string[] = [];
    const store = createRequestStore({ REQUEST_STORE: "cloudflare-kv", REQUESTS_HASH_SALT: "s3cret-salt", GROQ_API_KEY: "gsk_live" }, (m) => logs.push(m));
    expect(store).toBeInstanceOf(MemoryStore);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("cloudflare-kv");
    expect(logs[0]).not.toContain("s3cret-salt");
    expect(logs[0]).not.toContain("gsk_live");
  });
});

describe("MemoryStore", () => {
  it("returns copies so callers cannot mutate stored state", async () => {
    const store = new MemoryStore();
    const s = await store.load();
    s.records.x = { requestId: "x", listenerKey: "", networkKey: "", trackFile: "", displayName: "", dedication: "", submittedMs: 0 };
    expect((await store.load()).records).toEqual({});
  });

  it("can be seeded and bumps the version on each accepted write", async () => {
    const store = new MemoryStore({ ...emptyState(), version: 5 });
    expect(await store.save(emptyState(), 4)).toEqual({ ok: false, conflict: true });
    expect(await store.save(emptyState(), 5)).toEqual({ ok: true });
    expect((await store.load()).version).toBe(6);
  });
});
