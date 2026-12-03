import { describe, expect, it } from "vitest";
import { REQUEST_TTL_MS } from "./constants";
import { emptyState } from "./store";
import { submitRequest, type SubmitContext } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { START, TRACK_A, licenses, playlist } from "./testing/fixtures";
import type { RequestState } from "./types";

const TOKEN = "listener-token-abcdefghij";
const ctx = (over: Partial<SubmitContext> = {}): SubmitContext => ({
  stationTime: START,
  crypto: new StubCrypto(),
  networkAddress: "203.0.113.7",
  moderation: { terms: ["idiot"], patterns: [] },
  playlist,
  licenses,
  ...over,
});
const body = (over: Record<string, unknown> = {}) => JSON.stringify({ trackFile: TRACK_A, displayName: "Ada", listenerToken: TOKEN, ...over });

describe("submitRequest examples", () => {
  it("stores a queued record at the injected Station_Time with a missing dedication as \"\" (Req 1.2, 1.6)", () => {
    const { state, response } = submitRequest(emptyState(), body(), ctx({ stationTime: START + 1234 }));
    expect(response).toEqual({ requestId: expect.any(String), status: "queued" });
    const r = state.records[response.requestId!]!;
    expect(r.submittedMs).toBe(START + 1234);
    expect(r.dedication).toBe("");
    expect(r.displayName).toBe("Ada");
  });

  it("never stores the raw token or address (Req 10.4)", () => {
    const { state } = submitRequest(emptyState(), body(), ctx());
    const json = JSON.stringify(state);
    expect(json).not.toContain(TOKEN);
    expect(json).not.toContain("203.0.113.7");
  });

  it("rejects a second submission while the first is active with rate_limited (Req 4.2)", () => {
    const c = ctx();
    const first = submitRequest(emptyState(), body(), c);
    const second = submitRequest(first.state, body({ displayName: "Moth" }), c);
    expect(second.response).toMatchObject({ status: "rejected", reason: "rate_limited" });
    // Once the first one is terminal, the listener may send again.
    const later = submitRequest(second.state, body(), { ...c, stationTime: START + REQUEST_TTL_MS });
    expect(later.response.status).toBe("queued");
  });

  it("counts a moderation reject toward the Rate_Limit (Req 4.4)", () => {
    const c = ctx();
    let state: RequestState = emptyState();
    for (let i = 0; i < 3; i++) {
      const r = submitRequest(state, body({ displayName: "idiot" }), { ...c, stationTime: START + i });
      expect(r.response.reason).toBe("name_disallowed");
      state = r.state;
    }
    expect(submitRequest(state, body(), { ...c, stationTime: START + 10 }).response.reason).toBe("rate_limited");
  });

  it("stores a rejected record only when the Listener_Token was present (Req 1.5)", () => {
    const withToken = submitRequest(emptyState(), body({ displayName: "" }), ctx());
    expect(withToken.response).toMatchObject({ status: "rejected", reason: "name_missing", requestId: expect.any(String) });
    expect(Object.values(withToken.state.records)).toEqual([expect.objectContaining({ rejectReason: "name_missing", displayName: "" })]);
    const noToken = submitRequest(emptyState(), JSON.stringify({ trackFile: TRACK_A, displayName: "" }), ctx());
    expect(noToken.response).toMatchObject({ status: "rejected", reason: "malformed_request" });
    expect(noToken.response.requestId).toBeUndefined();
    expect(noToken.state.records).toEqual({});
  });
});
