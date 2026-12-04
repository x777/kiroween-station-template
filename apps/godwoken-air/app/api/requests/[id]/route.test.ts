import { describe, expect, it } from "vitest";
import { AIR_LEAD_MS } from "@station/core/lib/requests/constants";
import { DEFAULT_REQUEST_RULES } from "@station/core/lib/requests/rules";
import { EVENING_TRACK, T0, harness, newToken, post, statusRequest, submission } from "../_lib/test-harness";

async function submitOne(h: ReturnType<typeof harness>["h"], token: string, over: Record<string, unknown> = {}) {
  return (await (await h.submit(post(submission(token, over)))).json()) as { requestId: string };
}

describe("GET /api/requests/:id (Req 5.6, 5.7)", () => {
  it("returns queued with the track title and artist while no slot fits", async () => {
    // The lead time is longer than the TTL here, so no Air_Slot can take the request before it expires.
    const { h } = harness({ content: { requestRules: { ...DEFAULT_REQUEST_RULES, airLeadMs: DEFAULT_REQUEST_RULES.ttlMs + 1 } } });
    const token = newToken();
    const { requestId } = await submitOne(h, token);
    const res = await h.status(statusRequest(token), requestId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      requestId,
      status: "queued",
      track: { file: EVENING_TRACK, title: "Placeholder Tone, Evening 1", artist: expect.any(String) },
      utcMs: T0,
    });
  });

  it("returns scheduled with the Aired_Time, then aired at that time", async () => {
    const { h, setTime } = harness();
    const token = newToken();
    const { requestId } = await submitOne(h, token);
    setTime(T0 + 1000);
    const scheduled = await (await h.status(statusRequest(token), requestId)).json();
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.airedMs).toBeGreaterThanOrEqual(T0 + 1000 + AIR_LEAD_MS);
    setTime(scheduled.airedMs);
    const aired = await (await h.status(statusRequest(token), requestId)).json();
    expect(aired).toMatchObject({ status: "aired", airedMs: scheduled.airedMs });
  });

  it("returns rejected with the code and text for a request rejected at submission", async () => {
    const { h } = harness();
    const token = newToken();
    const { requestId } = await submitOne(h, token, { displayName: "" });
    const body = await (await h.status(statusRequest(token), requestId)).json();
    expect(body).toMatchObject({ status: "rejected", reason: "name_missing", reasonText: expect.any(String) });
    expect(body.airedMs).toBeUndefined();
  });

  it("gives byte-identical 404s for an unknown id, a wrong token and no token", async () => {
    const { h } = harness();
    const token = newToken();
    const { requestId } = await submitOne(h, token);
    const responses = [
      await h.status(statusRequest(token), "does-not-exist"),
      await h.status(statusRequest(newToken()), requestId),
      await h.status(statusRequest(), requestId),
      await h.status(statusRequest(token), "__proto__"),
    ];
    const bodies = await Promise.all(responses.map((r) => r.text()));
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(new Set(bodies).size).toBe(1);
  });
});
