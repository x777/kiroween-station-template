import { describe, expect, it } from "vitest";
import { QUEUE_CAPACITY, REQUEST_TTL_MS } from "@station/core/lib/requests/constants";
import { REJECT_REASON_TEXT, type RejectReason } from "@station/core/lib/requests/reject-reason";
import { legacyRequestContent as loadCommittedContent } from "@station/core/test/request-content";
import { T0, harness, newToken, post, statusRequest, submission } from "./_lib/test-harness";

async function expectReject(res: Response, reason: RejectReason) {
  const body = await res.json();
  expect(body.status).toBe("rejected");
  expect(body.reason).toBe(reason);
  expect(body.reasonText).toBe(REJECT_REASON_TEXT[reason]);
  expect(res.headers.get("cache-control")).toBe("no-store");
}

describe("POST /api/requests: one submission per Reject_Reason (Req 11.3)", () => {
  it("queues a valid request and returns its id (Req 1.1)", async () => {
    const { h } = harness();
    const res = await h.submit(post(submission(newToken())));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ requestId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/), status: "queued" });
  });

  it("malformed_request", async () => {
    const { h } = harness();
    await expectReject(await h.submit(post("{not json")), "malformed_request");
    await expectReject(await h.submit(post(submission(newToken(), { dedication: "x".repeat(3000) }))), "malformed_request");
  });

  it.each<[RejectReason, Record<string, unknown>]>([
    ["name_missing", { displayName: " \t " }],
    ["name_too_long", { displayName: "N".repeat(33) }],
    ["name_disallowed", { displayName: "www.night.example" }],
    ["message_too_long", { dedication: "d".repeat(201) }],
    ["message_disallowed", { dedication: "listen on Spotify" }],
    ["not_in_catalog", { trackFile: "public/audio/music/not-a-track.mp3" }],
  ])("%s", async (reason, over) => {
    const { h } = harness();
    await expectReject(await h.submit(post(submission(newToken(), over))), reason);
  });

  it("rate_limited", async () => {
    const { h } = harness();
    const token = newToken();
    expect((await h.submit(post(submission(token)))).status).toBe(201);
    const res = await h.submit(post(submission(token)));
    expect(res.status).toBe(429);
    await expectReject(res, "rate_limited");
  });

  it("queue_full", async () => {
    const { h } = harness();
    for (let i = 0; i < QUEUE_CAPACITY; i++) {
      expect((await h.submit(post(submission(newToken()), `203.0.113.${i}`))).status).toBe(201);
    }
    await expectReject(await h.submit(post(submission(newToken()), "192.0.2.99")), "queue_full");
  });

  it("expired", async () => {
    const { h, setTime } = harness();
    const token = newToken();
    const { requestId } = await (await h.submit(post(submission(token)))).json();
    setTime(T0 + REQUEST_TTL_MS);
    await expectReject(await h.status(statusRequest(token), requestId), "expired");
  });

  it("read_failed (persona templates exceed the segment bound)", async () => {
    const committed = loadCommittedContent();
    const long = `${"and the lamp stays warm ".repeat(40)}`;
    const personas = committed.personas.map((p) => ({
      ...p,
      requestRead: { ...p.requestRead, withDedication: [`{name} {dedication} {title} {artist} ${long}`], withoutDedication: [`{name} {title} {artist} ${long}`] },
    }));
    const { h, setTime } = harness({ content: { personas } });
    const token = newToken();
    const { requestId } = await (await h.submit(post(submission(token)))).json();
    setTime(T0 + 1000);
    await expectReject(await h.status(statusRequest(token), requestId), "read_failed");
  });
});
