import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NUM_RUNS } from "../scheduler/testing/helpers";
import { MemoryStore, createRequestStore, emptyState } from "./store";
import { arbAirLog, arbRecord } from "./testing/arbitraries";
import type { RequestRecord2, RequestState } from "./types";
import { CAS_SCRIPT, UpstashStore, connectUpstash, type UpstashClient } from "./upstash-store";

/** Redis in a Map. `eval` does what CAS_SCRIPT does, on the same text; `get` parses JSON as the Upstash client does by default. */
class FakeUpstash implements UpstashClient {
  readonly data = new Map<string, string>();
  constructor(private readonly parsesJson = true) {}

  async get(key: string): Promise<unknown> {
    const value = this.data.get(key);
    if (value === undefined) return null;
    if (!this.parsesJson) return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  async eval(script: string, [key]: string[], [expected, next]: string[]): Promise<unknown> {
    expect(script).toBe(CAS_SCRIPT);
    const stored = this.data.get(key!);
    const version = stored === undefined ? "0" : /^\{"version":(\d+)[,}]/.exec(stored)?.[1];
    if (version === undefined) throw new Error("ERR the stored request state is malformed");
    if (version !== expected) return 0;
    this.data.set(key!, next!);
    return 1;
  }
}

const record: RequestRecord2 = { requestId: "req-1", listenerKey: "l", networkKey: "n", trackFile: "a.mp3", displayName: "Ada", dedication: "", submittedMs: 5 };
const filled = (): RequestState => ({ ...emptyState(), records: { "req-1": record }, counters: { byKey: { "l:l": [5] } } });

afterEach(() => vi.unstubAllGlobals());

describe("UpstashStore", () => {
  it("loads the empty state at version 0 when nothing is stored", async () => {
    expect(await new UpstashStore(new FakeUpstash()).load()).toEqual(emptyState());
  });

  it.each([[true], [false]])("loads what was saved, with the version one higher (client parses JSON: %s)", async (parsesJson) => {
    const store = new UpstashStore(new FakeUpstash(parsesJson));
    expect(await store.save({ ...filled(), version: 999 }, 0)).toEqual({ ok: true });
    expect(await store.load()).toEqual({ ...filled(), version: 1 });
    expect(await store.save(emptyState(), 1)).toEqual({ ok: true });
    expect(await store.load()).toEqual({ ...emptyState(), version: 2 });
  });

  it("refuses a stale version and leaves the stored state unchanged", async () => {
    const client = new FakeUpstash();
    const store = new UpstashStore(client);
    await store.save(filled(), 0);
    const before = new Map(client.data);
    expect(await store.save(emptyState(), 0)).toEqual({ ok: false, conflict: true });
    expect(client.data).toEqual(before);
  });

  it("returns copies, even when the client hands out one shared object", async () => {
    const shared = { ...emptyState(), version: 3 };
    const store = new UpstashStore({ get: async () => shared, eval: async () => 0 });
    (await store.load()).records.x = record;
    expect((await store.load()).records).toEqual({});
  });

  it("keeps each prefix apart", async () => {
    const client = new FakeUpstash();
    await new UpstashStore(client, "one").save(filled(), 0);
    expect(await new UpstashStore(client, "two").load()).toEqual(emptyState());
    expect([...client.data.keys()]).toEqual(["station:requests:one:state"]);
  });

  it.each(["not json", "5", "[]", '{"version":1}', '{"version":-1,"records":{},"airLog":{"assignments":[]},"counters":{"byKey":{}}}'])(
    "throws on the malformed stored value %s instead of resetting it",
    async (value) => {
      for (const parsesJson of [true, false]) {
        const client = new FakeUpstash(parsesJson);
        const store = new UpstashStore(client);
        client.data.set(store.key, value);
        await expect(store.load()).rejects.toThrow(/malformed/);
        expect(client.data.get(store.key)).toBe(value);
      }
    },
  );

  it("behaves like the Memory_Store for any sequence of saves", async () => {
    const arbState: fc.Arbitrary<RequestState> = fc.record({
      version: fc.nat(),
      records: fc.array(arbRecord, { maxLength: 3 }).map((rs) => Object.fromEntries(rs.map((r) => [r.requestId, r]))),
      airLog: arbAirLog,
      counters: fc.record({ byKey: fc.dictionary(fc.stringMatching(/^[ln]:[a-f0-9]{4}$/), fc.array(fc.nat(), { maxLength: 3 }), { maxKeys: 3 }) }),
    });
    // Mostly the current version or one near it, so that runs mix accepted and refused saves.
    const arbOp = fc.record({ next: arbState, skew: fc.oneof(fc.constant(0), fc.integer({ min: -3, max: 3 })) });
    await fc.assert(
      fc.asyncProperty(fc.array(arbOp, { maxLength: 15 }), fc.boolean(), async (ops, parsesJson) => {
        const memory = new MemoryStore();
        const upstash = new UpstashStore(new FakeUpstash(parsesJson));
        for (const { next, skew } of ops) {
          const expected = (await memory.load()).version + skew;
          expect(await upstash.save(next, expected)).toEqual(await memory.save(next, expected));
        }
        // As JSON values: generated dictionaries may have no prototype.
        const plain = (s: RequestState) => JSON.parse(JSON.stringify(s)) as unknown;
        expect(plain(await upstash.load())).toEqual(plain(await memory.load()));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Store_Factory with REQUEST_STORE=upstash", () => {
  const KV = { KV_REST_API_URL: "https://kv.example", KV_REST_API_TOKEN: "kv-secret" };
  const UPSTASH = { UPSTASH_REDIS_REST_URL: "https://up.example", UPSTASH_REDIS_REST_TOKEN: "up-secret" };
  const MISSING =
    "[requests] REQUEST_STORE=upstash but no Upstash REST URL/token found (set KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN); using the in-memory store.";

  function create(env: Record<string, string>) {
    const logs: string[] = [];
    const connected: string[][] = [];
    const store = createRequestStore({ REQUEST_STORE: "upstash", ...env }, (m) => logs.push(m), (...args) => {
      connected.push(args);
      return new FakeUpstash();
    });
    return { store, logs, connected };
  }

  it.each([
    ["the KV_* pair", KV, ["https://kv.example", "kv-secret"]],
    ["the UPSTASH_* pair", UPSTASH, ["https://up.example", "up-secret"]],
    ["the KV_* pair first when both are set", { ...UPSTASH, ...KV }, ["https://kv.example", "kv-secret"]],
    ["the full pair when the KV_* pair is half set", { ...UPSTASH, KV_REST_API_URL: KV.KV_REST_API_URL }, ["https://up.example", "up-secret"]],
  ])("connects with %s and logs nothing", (_name, env, credentials) => {
    const { store, logs, connected } = create(env);
    expect(store).toBeInstanceOf(UpstashStore);
    expect(connected).toEqual([credentials]);
    expect(logs).toEqual([]);
  });

  it("reads the key prefix from REQUEST_STORE_PREFIX, by default station", () => {
    expect((create(KV).store as UpstashStore).key).toBe("station:requests:station:state");
    expect((create({ ...KV, REQUEST_STORE_PREFIX: " night " }).store as UpstashStore).key).toBe("station:requests:night:state");
  });

  it.each([
    ["no variable", {}],
    ["empty variables", { KV_REST_API_URL: "", KV_REST_API_TOKEN: " " }],
    ["only a URL", { KV_REST_API_URL: KV.KV_REST_API_URL }],
    ["only a token", { UPSTASH_REDIS_REST_TOKEN: UPSTASH.UPSTASH_REDIS_REST_TOKEN }],
    ["half of each pair", { KV_REST_API_URL: KV.KV_REST_API_URL, UPSTASH_REDIS_REST_TOKEN: UPSTASH.UPSTASH_REDIS_REST_TOKEN }],
  ])("falls back to the Memory_Store with %s, naming only the variables", (_name, env) => {
    const { store, logs, connected } = create(env);
    expect(store).toBeInstanceOf(MemoryStore);
    expect(connected).toEqual([]);
    expect(logs).toEqual([MISSING]);
  });

  it("falls back to the Memory_Store for a malformed URL without logging it", () => {
    const logs: string[] = [];
    const env = { REQUEST_STORE: "upstash", KV_REST_API_URL: "rediss://default:pw-secret@kv.example", KV_REST_API_TOKEN: "kv-secret" };
    expect(createRequestStore(env, (m) => logs.push(m))).toBeInstanceOf(MemoryStore);
    expect(logs).toEqual(["[requests] REQUEST_STORE=upstash but KV_REST_API_URL is not a valid https URL; using the in-memory store."]);
  });
});

describe("connectUpstash", () => {
  const store = () => new UpstashStore(connectUpstash("https://db-host.example", "kv-secret"));
  const unreachable = () => Promise.reject(new TypeError("fetch failed", { cause: new Error("getaddrinfo ENOTFOUND db-host.example") }));

  it("sends a save once, so a lost answer is never mistaken for a conflict, and tries a read twice", async () => {
    const fetch = vi.fn(unreachable);
    vi.stubGlobal("fetch", fetch);
    await expect(store().save(emptyState(), 0)).rejects.toThrow("[requests] Upstash could not save the request state: no usable answer");
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockClear();
    await expect(store().load()).rejects.toThrow("[requests] Upstash could not read the request state: no usable answer");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports the server's reason without the command, the host or the token", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "WRONGPASS invalid or missing auth token" }, { status: 401 }));
    const error = await store().save(filled(), 0).catch((e: unknown) => e as Error);
    expect(error).toEqual(new Error("[requests] Upstash could not save the request state: WRONGPASS invalid or missing auth token"));
    expect((error as Error).cause).toBeUndefined();
  });
});
