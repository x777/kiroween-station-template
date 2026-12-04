import { describe, expect, it } from "vitest";
import { REQUEST_STATUS_POLL_MS } from "../../lib/radio/constants";
import { REJECT_REASON_TEXT } from "../../lib/requests/reject-reason";
import { STORAGE_KEYS } from "../../test/legacy-station";
import { createRequestSlipController, type FetchJson, type JsonResponse, type StoragePort } from "./request-slip-controller";

const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA";
const NOW = Date.UTC(2026, 10, 26, 20, 0, 0);
const CATALOG = { tracks: [{ file: "public/audio/music/a.wav", title: "Lanterns", artist: "Choir", blockId: "evening" }] };

type Route = (init?: Parameters<FetchJson>[1]) => JsonResponse | Promise<JsonResponse>;

function harness(routes: Record<string, Route>, stored: Record<string, string> = {}, opts: { storageThrows?: boolean } = {}) {
  const calls: { url: string; init?: Parameters<FetchJson>[1] }[] = [];
  const fetchJson: FetchJson = async (url, init) => {
    calls.push({ url, ...(init ? { init } : {}) });
    const key = Object.keys(routes).find((k) => url === k || (k.endsWith("*") && url.startsWith(k.slice(0, -1))));
    if (!key) throw new TypeError("network down");
    return routes[key]!(init);
  };
  const data = { ...stored };
  const storage: StoragePort = {
    get: (k) => {
      if (opts.storageThrows) throw new Error("denied");
      return data[k];
    },
    set: (k, v) => {
      if (opts.storageThrows) throw new Error("denied");
      data[k] = v;
    },
    remove: (k) => {
      if (opts.storageThrows) throw new Error("denied");
      delete data[k];
    },
  };
  const timers: { ms: number; fn: () => void; alive: boolean }[] = [];
  const c = createRequestSlipController({
    fetchJson,
    storage,
    storageKeys: STORAGE_KEYS,
    getListenerToken: () => TOKEN,
    setTimer: (ms, fn) => {
      const t = { ms, fn, alive: true };
      timers.push(t);
      return () => {
        t.alive = false;
      };
    },
    stationNow: () => NOW,
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const runTimers = async () => {
    const due = timers.filter((t) => t.alive);
    for (const t of due) {
      t.alive = false;
      t.fn();
    }
    await flush();
    return due;
  };
  return { c, calls, data, timers, flush, runTimers };
}

const statusBody = (status: string, extra: Record<string, unknown> = {}) => ({
  status: 200,
  body: { requestId: "req_1", status, track: { title: "Lanterns", artist: "Choir" }, utcMs: NOW, ...extra },
});

describe("request slip controller", () => {
  it("loads the catalog (Req 11.1)", async () => {
    const h = harness({ "/api/requests/catalog": () => ({ status: 200, body: CATALOG }) });
    h.c.start();
    await h.flush();
    expect(h.c.view().catalogState).toBe("ready");
    expect(h.c.view().catalog).toEqual([{ file: "public/audio/music/a.wav", title: "Lanterns", artist: "Choir" }]);
  });

  it("keeps the blocks each record airs in, and shows the show named by an off_block rejection", async () => {
    const airsIn = [{ blockId: "evening", showLabel: "Evenings with Ada" }];
    const h = harness({
      "/api/requests/catalog": () => ({ status: 200, body: { tracks: [{ ...CATALOG.tracks[0], airsIn }] } }),
      "/api/requests": () => ({ status: 422, body: { status: "rejected", reason: "off_block", reasonText: REJECT_REASON_TEXT.off_block, airsIn: "Evenings with Ada" } }),
    });
    h.c.start();
    await h.flush();
    expect(h.c.view().catalog[0]?.airsIn).toEqual(airsIn);
    expect(await h.c.submit({ trackFile: "public/audio/music/a.wav", displayName: "Moth", dedication: "" })).toBe(false);
    expect(h.c.view().display).toMatchObject({ status: "rejected", reason: "off_block", reasonText: expect.stringContaining("It airs in Evenings with Ada.") });
    expect(h.c.view().tracked).toBeUndefined();
  });

  it("a failed catalog load shows an error state that can be retried", async () => {
    const h = harness({});
    h.c.start();
    await h.flush();
    expect(h.c.view().catalogState).toBe("error");
  });

  it("submits the body with the token, stores the Tracked_Request and polls until terminal (Req 11.3, 11.5, 11.7, 11.8)", async () => {
    let status = "queued";
    const h = harness({
      "/api/requests/catalog": () => ({ status: 200, body: CATALOG }),
      "/api/requests": () => ({ status: 201, body: { requestId: "req_1", status: "queued" } }),
      "/api/requests/*": () => statusBody(status, status === "scheduled" ? { airedMs: NOW + 150_000 } : status === "aired" ? { airedMs: NOW - 1000 } : {}),
    });
    h.c.start();
    await h.flush();
    await h.c.submit({ trackFile: "public/audio/music/a.wav", displayName: "Moth", dedication: "for the late shift" });
    const post = h.calls.find((x) => x.init?.method === "POST")!;
    expect(post.url).toBe("/api/requests");
    expect(JSON.parse(post.init!.body!)).toEqual({ trackFile: "public/audio/music/a.wav", displayName: "Moth", dedication: "for the late shift", listenerToken: TOKEN });
    expect(h.c.view().display?.statusText).toBe("On the request board");
    expect(h.c.view().acceptedCount).toBe(1);
    const stored = JSON.parse(h.data[STORAGE_KEYS.trackedRequest]!);
    expect(stored).toEqual({ requestId: "req_1", status: "queued", trackTitle: "Lanterns" });
    expect(JSON.stringify(stored)).not.toMatch(/Moth|late shift|AAAA/);

    expect(h.timers.filter((t) => t.alive).map((t) => t.ms)).toEqual([REQUEST_STATUS_POLL_MS]);
    expect(REQUEST_STATUS_POLL_MS).toBeLessThanOrEqual(15_000);
    status = "scheduled";
    await h.runTimers();
    const get = h.calls.at(-1)!;
    expect(get.url).toBe("/api/requests/req_1");
    expect(get.init?.headers?.["x-listener-token"]).toBe(TOKEN);
    expect(h.c.view().display).toMatchObject({ status: "scheduled", statusText: "Coming up", minutesUntil: 3, trackTitle: "Lanterns" });
    status = "aired";
    await h.runTimers();
    expect(h.c.view().display?.statusText).toBe("Read on air");
    expect(h.timers.some((t) => t.alive)).toBe(false);
  });

  it("shows the API reject reason text and does not track a rejected submission (Req 11.6)", async () => {
    const h = harness({ "/api/requests": () => ({ status: 422, body: { status: "rejected", reason: "name_missing", reasonText: REJECT_REASON_TEXT.name_missing } }) });
    await h.c.submit({ trackFile: "x", displayName: "", dedication: "" });
    expect(h.c.view().display).toMatchObject({ status: "rejected", statusText: "Sent back", reasonText: REJECT_REASON_TEXT.name_missing, keepForm: false });
    expect(h.data[STORAGE_KEYS.trackedRequest]).toBeUndefined();
  });

  it("network and retry-later keep the form; one submit while in flight (Req 11.12, 11.13, 11.15)", async () => {
    let release: (r: JsonResponse) => void = () => {};
    const h = harness({ "/api/requests": () => new Promise<JsonResponse>((r) => (release = r)) });
    const first = h.c.submit({ trackFile: "x", displayName: "Moth", dedication: "" });
    expect(h.c.view().submitting).toBe(true);
    await h.c.submit({ trackFile: "x", displayName: "Moth", dedication: "" });
    expect(h.calls.filter((x) => x.init?.method === "POST")).toHaveLength(1);
    release({ status: 503, body: { status: "retry_later" } });
    await first;
    expect(h.c.view().display).toMatchObject({ message: "request-retry-later", keepForm: true });
    expect(h.c.view().submitting).toBe(false);

    const down = harness({});
    await down.c.submit({ trackFile: "x", displayName: "Moth", dedication: "" });
    expect(down.c.view().display).toMatchObject({ message: "request-network", keepForm: true });
  });

  it("fetches a stored Tracked_Request on load and clears it on not-found (Req 11.11, 11.14)", async () => {
    const stored = { [STORAGE_KEYS.trackedRequest]: JSON.stringify({ requestId: "req_1", status: "queued", trackTitle: "Lanterns" }) };
    const h = harness({ "/api/requests/*": () => ({ status: 404, body: { status: "not_found" } }) }, stored);
    h.c.start();
    expect(h.c.view().tracked?.requestId).toBe("req_1");
    await h.flush();
    expect(h.calls.some((x) => x.url === "/api/requests/req_1")).toBe(true);
    expect(h.c.view().display).toMatchObject({ message: "request-not-found", clearTracked: true });
    expect(h.c.view().tracked).toBeUndefined();
    expect(h.data[STORAGE_KEYS.trackedRequest]).toBeUndefined();
  });

  it("drops a malformed stored record and survives storage that throws", async () => {
    const h = harness({}, { [STORAGE_KEYS.trackedRequest]: "{not json" });
    h.c.start();
    expect(h.c.view().tracked).toBeUndefined();
    expect(h.data[STORAGE_KEYS.trackedRequest]).toBeUndefined();

    const t = harness({ "/api/requests": () => ({ status: 201, body: { requestId: "req_2", status: "queued" } }) }, {}, { storageThrows: true });
    t.c.start();
    await t.c.submit({ trackFile: "x", displayName: "Moth", dedication: "" });
    expect(t.c.view().tracked?.requestId).toBe("req_2");
  });
});
