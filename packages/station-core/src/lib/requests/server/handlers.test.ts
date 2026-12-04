// station-template task 4.2 (Req 1.2, 8.4): the Request_API handlers live in the core and serve only the content
// an app hands them, with no committed default; one process-wide instance is shared by every route module.
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestableTracks } from "../catalog";
import { MemoryStore } from "../store";
import { StubCrypto } from "../testing/crypto-stub";
import { START, TRACK_A, TRACK_B, blockConfig, licenses, manifest, playlist, selectorCtx } from "../testing/fixtures";
import { LISTENER_TOKEN_HEADER, createRequestHandlers, defaultRequestHandlers, type RequestContent } from "./handlers";

/** A whole station's request content from the request fixtures: two catalog tracks in the evening block. */
const fixtureContent = (): RequestContent => ({
  ...selectorCtx(),
  moderation: { terms: ["spotify"], patterns: [] },
  base: { seed: "handlers-test", playlist, manifest, segments: { segments: [] }, blockConfig },
});

const post = (body: unknown) =>
  new Request("http://localhost/api/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const submission = (trackFile: string, over: Record<string, unknown> = {}) => ({
  trackFile,
  displayName: "Night Owl",
  dedication: "",
  listenerToken: "listener-token-000001-abcdef",
  ...over,
});
const handlers = () => createRequestHandlers({ content: fixtureContent(), env: {}, now: () => START, log: () => {}, store: new MemoryStore(), crypto: new StubCrypto() });

describe("createRequestHandlers serves the content it is given", () => {
  it("lists the requestable tracks of that content, uncached", async () => {
    const res = handlers().catalog();
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { tracks: { file: string }[] };
    expect(body).toEqual(JSON.parse(JSON.stringify({ tracks: requestableTracks(playlist, licenses) })));
    expect(body.tracks.map((t) => t.file).sort()).toEqual([TRACK_A, TRACK_B]);
  });

  it("queues a track from that playlist, rejects one outside it, and moderates with that content's rules", async () => {
    const h = handlers();
    expect((await h.submit(post(submission(TRACK_A)))).status).toBe(201);
    const outside = await h.submit(post(submission("public/audio/music/placeholder-evening-01.wav", { listenerToken: "listener-token-000002-abcdef" })));
    expect(outside.status).toBe(422);
    expect(await outside.json()).toMatchObject({ status: "rejected", reason: "not_in_catalog" });
    const banned = await h.submit(post(submission(TRACK_B, { displayName: "Spotify", listenerToken: "listener-token-000003-abcdef" })));
    expect(await banned.json()).toMatchObject({ status: "rejected", reason: "name_disallowed" });
  });

  it("rejects a track of another block with off_block and that block's show, and lists each track's shows", async () => {
    const LATE = START + 3.5 * 3_600_000;
    const content = { ...fixtureContent(), showLabels: { evening: "Evenings with Ada" } };
    const h = createRequestHandlers({ content, env: {}, now: () => LATE, log: () => {}, store: new MemoryStore(), crypto: new StubCrypto() });
    const res = await h.submit(post(submission(TRACK_A)));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ status: "rejected", reason: "off_block", airsIn: "Evenings with Ada" });
    const { tracks } = (await h.catalog().json()) as { tracks: { airsIn: unknown }[] };
    expect(tracks.map((t) => t.airsIn)).toEqual([[{ blockId: "evening", showLabel: "Evenings with Ada" }], [{ blockId: "evening", showLabel: "Evenings with Ada" }]]);
  });

  it("answers a status request with the title and artist from that content's licences", async () => {
    const h = handlers();
    const { requestId } = (await (await h.submit(post(submission(TRACK_A)))).json()) as { requestId: string };
    const status = await h.status(new Request("http://localhost/api/requests/x", { headers: { [LISTENER_TOKEN_HEADER]: "listener-token-000001-abcdef" } }), requestId);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ requestId, track: { file: TRACK_A, title: "Lantern Waltz", artist: "Lantern Waltz Ensemble" } });
  });
});

describe("defaultRequestHandlers", () => {
  const g = globalThis as { __stationRequestHandlers?: unknown };
  afterEach(() => {
    delete g.__stationRequestHandlers;
    vi.restoreAllMocks();
  });

  it("builds one process-wide instance under __stationRequestHandlers and loads the content once", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    delete g.__stationRequestHandlers;
    let loads = 0;
    const load = () => {
      loads++;
      return fixtureContent();
    };
    const first = defaultRequestHandlers(load);
    expect(defaultRequestHandlers(load)).toBe(first);
    expect(loads).toBe(1);
    expect(g.__stationRequestHandlers).toBe(first);
  });
});
