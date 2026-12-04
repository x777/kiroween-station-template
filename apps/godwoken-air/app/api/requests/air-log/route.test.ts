import { describe, expect, it } from "vitest";
import { AIR_LOG_RETENTION_MS } from "@station/core/lib/requests/constants";
import { EVENING_TRACK, T0, harness, newToken, post, statusRequest, submission } from "../_lib/test-harness";

describe("GET /api/requests/air-log (Req 7.1, 7.2)", () => {
  it("publishes assignments until their slot ended RETENTION ago, with server time and no keys", async () => {
    const { h, setTime, store } = harness();
    const token = newToken();
    const { requestId } = await (await h.submit(post(submission(token)))).json();
    setTime(T0 + 1000);
    const first = await h.airLog();
    expect(first.headers.get("cache-control")).toBe("no-store");
    const log = await first.json();
    expect(log.utcMs).toBe(T0 + 1000);
    expect(log.assignments).toHaveLength(1);
    const a = log.assignments[0];
    expect(Object.keys(a).sort()).toEqual(["airedMs", "assignedMs", "blockId", "personaId", "readDurationMs", "readText", "requestId", "trackFile"]);
    expect(a.requestId).toBe(requestId);

    const state = await store.load();
    const rec = state.records[requestId]!;
    const raw = JSON.stringify(log);
    for (const secret of [rec.listenerKey, rec.networkKey, token, "198.51.100.7"]) expect(raw).not.toContain(secret);

    const slotEnd = a.airedMs + a.readDurationMs + 30_000; // placeholder-evening-01 is 30 s
    expect(a.trackFile).toBe(EVENING_TRACK);
    setTime(slotEnd + AIR_LOG_RETENTION_MS);
    expect((await (await h.airLog()).json()).assignments).toHaveLength(1);
    setTime(slotEnd + AIR_LOG_RETENTION_MS + 1);
    expect((await (await h.airLog()).json()).assignments).toHaveLength(0);
    // The record itself is still there and aired.
    expect((await (await h.status(statusRequest(token), requestId)).json()).status).toBe("aired");
  });

  it("lists the requestable catalog for the request slip", async () => {
    const { h } = harness();
    const body = await h.catalog().json();
    expect(body.tracks.length).toBeGreaterThan(0);
    expect(body.tracks[0]).toEqual({ file: expect.any(String), title: expect.any(String), artist: expect.any(String), blockId: expect.any(String), airsIn: [{ blockId: "evening", showLabel: "the evening show" }] });
  });
});
