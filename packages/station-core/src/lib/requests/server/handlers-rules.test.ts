// station-template task 9.14 (Req 8.1, 8.4): createRequestHandlers threads the station's Request_Rules from its content
// into the submission pipeline, the selector and the status, with today's rules when the content names none. The
// handlers moderate by rule and call no provider.
import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "../rules";
import { MemoryStore } from "../store";
import { StubCrypto } from "../testing/crypto-stub";
import { START, TRACK_A, blockConfig, manifest, playlist, selectorCtx } from "../testing/fixtures";
import { LISTENER_TOKEN_HEADER, createRequestHandlers, type RequestContent } from "./handlers";

const content = (requestRules?: RequestRules): RequestContent => ({
  ...selectorCtx(),
  moderation: { terms: ["spotify"], patterns: [] },
  base: { seed: "handlers-rules", playlist, manifest, segments: { segments: [] }, blockConfig },
  ...(requestRules ? { requestRules } : {}),
});
const post = (token: string, displayName = "Night Owl") =>
  new Request("http://localhost/api/requests", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${token.length}` },
    body: JSON.stringify({ trackFile: TRACK_A, displayName, dedication: "", listenerToken: token }),
  });
const statusOf = (token: string) => new Request("http://localhost/api/requests/x", { headers: { [LISTENER_TOKEN_HEADER]: token } });

function handlers(requestRules?: RequestRules) {
  let t = START;
  const h = createRequestHandlers({ content: content(requestRules), env: {}, now: () => t, log: () => {}, store: new MemoryStore(), crypto: new StubCrypto() });
  return { h, setTime: (ms: number) => void (t = ms) };
}

describe("createRequestHandlers with a station's Request_Rules", () => {
  // A lead time longer than the TTL: no request can be assigned a slot, so each stays queued until it expires.
  const letters: RequestRules = { ...DEFAULT_REQUEST_RULES, queueCapacity: 1, ttlMs: 600_000, airLeadMs: 900_000, displayNameMax: 12 };

  it("caps the queue, holds back the lead time and expires at the station's TTL", async () => {
    const { h, setTime } = handlers(letters);
    const a = await h.submit(post("listener-token-aaaaaaaaaa"));
    expect(a.status).toBe(201);
    const { requestId } = (await a.json()) as { requestId: string };
    const full = await h.submit(post("listener-token-bbbbbbbbbbb"));
    expect([full.status, ((await full.json()) as { reason: string }).reason]).toEqual([422, "queue_full"]);
    setTime(START + 599_999);
    expect(((await (await h.status(statusOf("listener-token-aaaaaaaaaa"), requestId)).json()) as { status: string }).status).toBe("queued");
    setTime(START + 600_000);
    expect(await (await h.status(statusOf("listener-token-aaaaaaaaaa"), requestId)).json()).toMatchObject({ status: "rejected", reason: "expired" });
    expect((await h.submit(post("listener-token-bbbbbbbbbbb"))).status).toBe(201);
  });

  it("moderates names against the station's limit", async () => {
    const { h } = handlers(letters);
    const res = await h.submit(post("listener-token-cccccccccc", "A Very Long Name"));
    expect([res.status, ((await res.json()) as { reason: string }).reason]).toEqual([422, "name_too_long"]);
  });

  it("keeps today's rules without any", async () => {
    const { h } = handlers();
    expect((await h.submit(post("listener-token-dddddddddd", "A Very Long Name"))).status).toBe(201);
    expect((await h.submit(post("listener-token-eeeeeeeeeee"))).status).toBe(201);
  });
});
