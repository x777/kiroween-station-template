import { describe, expect, it } from "vitest";
import { REQUEST_TTL_MS } from "./constants";
import { REJECT_REASON_TEXT } from "./reject-reason";
import { emptyState } from "./store";
import { submitRequest, type SubmitContext } from "./submit";
import { StubCrypto } from "./testing/crypto-stub";
import { START, TRACK_A, TRACK_B, blockConfig, licenses, playlist } from "./testing/fixtures";
import type { RequestState } from "./types";

const TOKEN = "listener-token-abcdefghij";
const ctx = (over: Partial<SubmitContext> = {}): SubmitContext => ({
  stationTime: START,
  crypto: new StubCrypto(),
  networkAddress: "203.0.113.7",
  moderation: { terms: ["idiot"], patterns: [] },
  playlist,
  licenses,
  blockConfig,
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

  describe("a track of another block", () => {
    /** 23:30 UTC: the late-night window, while both fixture tracks belong to the evening block. */
    const LATE = START + 3.5 * 3_600_000;

    it("is rejected with off_block and the show it airs in, and is never queued", () => {
      const showLabels = { evening: "Evenings with Ada", "late-night": "Late with Moth" };
      const { state, response } = submitRequest(emptyState(), body(), ctx({ stationTime: LATE, showLabels }));
      expect(response).toEqual({
        requestId: expect.any(String),
        status: "rejected",
        reason: "off_block",
        reasonText: REJECT_REASON_TEXT.off_block,
        airsIn: "Evenings with Ada",
      });
      expect(Object.values(state.records)).toEqual([expect.objectContaining({ trackFile: TRACK_A, rejectReason: "off_block", displayName: "" })]);
    });

    it("names no show when the block has no label", () => {
      const { response } = submitRequest(emptyState(), body(), ctx({ stationTime: LATE }));
      expect(response.reason).toBe("off_block");
      expect(response).not.toHaveProperty("airsIn");
    });

    it("follows the station clock to the exact start of the next block", () => {
      const lateStart = START + 3 * 3_600_000;
      expect(submitRequest(emptyState(), body(), ctx({ stationTime: lateStart - 1 })).response.status).toBe("queued");
      expect(submitRequest(emptyState(), body(), ctx({ stationTime: lateStart })).response.reason).toBe("off_block");
    });

    it("is queued when the playlist also gives the track to the block on air", () => {
      const both = { entries: [...playlist.entries, { file: TRACK_A, blockId: "late-night", durationMs: 60_000 }] };
      expect(submitRequest(emptyState(), body(), ctx({ stationTime: LATE, playlist: both })).response.status).toBe("queued");
      expect(submitRequest(emptyState(), body({ trackFile: TRACK_B }), ctx({ stationTime: LATE, playlist: both })).response.reason).toBe("off_block");
    });

    it("rejects a catalog track no slot can take (no usable duration)", () => {
      const unusable = { entries: [{ file: TRACK_A, blockId: "evening", durationMs: 0 }] };
      expect(submitRequest(emptyState(), body(), ctx({ playlist: unusable })).response.reason).toBe("off_block");
    });
  });
});
