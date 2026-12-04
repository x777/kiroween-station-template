// Feature: retro-radio-ui, Property 4: Request echo
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { REJECT_REASONS, REJECT_REASON_TEXT, rejectReasonText, type RejectReason } from "../requests/reject-reason";
import type { RequestStatus } from "../requests/types";
import { parseStatusResponse, parseSubmitResponse, slipDisplay, SLIP_STATUS_TEXT, type SlipDisplay, type SlipResponse } from "./request-slip";
import { NUM_RUNS } from "./testing/arbitraries";

const STATUSES: RequestStatus[] = ["queued", "scheduled", "aired", "rejected"];
const arbId = fc.stringMatching(/^[A-Za-z0-9_-]{8,22}$/);
const arbReason = fc.constantFrom(...REJECT_REASONS);
const arbNow = fc.integer({ min: 1_700_000_000_000, max: 1_900_000_000_000 });

// Well-formed bodies for every route outcome in the design API table.
const arbSubmit = fc.oneof(
  arbId.map((requestId) => ({ http: 201, body: { requestId, status: "queued" } as unknown })),
  fc.record({ reason: arbReason, requestId: fc.option(arbId, { nil: undefined }), http: fc.constantFrom(422, 429), show: fc.constantFrom(undefined, "The Late Show") }).map(({ reason, requestId, http, show }) => ({
    http,
    body: { status: "rejected", reason, reasonText: REJECT_REASON_TEXT[reason], ...(requestId ? { requestId } : {}), ...(reason === "off_block" && show ? { airsIn: show } : {}) } as unknown,
  })),
  fc.constant({ http: 503, body: { status: "retry_later", reasonText: "busy" } as unknown }),
);
const arbStatusBody = fc
  .record({ requestId: arbId, status: fc.constantFrom(...STATUSES), reason: arbReason, title: fc.string({ maxLength: 20 }), offset: fc.integer({ min: -600_000, max: 3_600_000 }), now: arbNow })
  .map(({ requestId, status, reason, title, offset, now }) => ({
    http: 200,
    body: {
      requestId,
      status,
      ...(status === "rejected" ? { reason, reasonText: REJECT_REASON_TEXT[reason] } : {}),
      track: { title, artist: "Someone" },
      ...(status === "scheduled" || status === "aired" ? { airedMs: now + offset } : {}),
      utcMs: now,
    } as unknown,
  }));
const arbStatus = fc.oneof(
  arbStatusBody,
  fc.constant({ http: 404, body: { status: "not_found" } as unknown }),
  fc.constant({ http: 503, body: { status: "retry_later" } as unknown }),
);
// Malformed: random JSON, wrong statuses, invented reasons and statuses.
const arbJunk = fc.oneof(
  fc.record({ http: fc.integer({ min: 100, max: 599 }), body: fc.jsonValue() as fc.Arbitrary<unknown> }),
  fc.record({ http: fc.constantFrom(200, 201, 422), body: fc.record({ status: fc.constantFrom("queued", "rejected", "lost", "aired"), reason: fc.constantFrom("nope", "expired", undefined), requestId: fc.constantFrom("", "ok_id_123", 7) }) as fc.Arbitrary<unknown> }),
  fc.record({ http: fc.constant(500), body: fc.constant(undefined as unknown) }),
);

function knownShape(r: SlipResponse, http: number, body: unknown): void {
  // Anything not network must echo the body exactly.
  const b = body as Record<string, unknown>;
  if (r.kind === "submitted" || r.kind === "status") {
    expect(r.status).toBe(b.status);
    expect((r as { reason?: RejectReason }).reason).toBe(b.reason);
  }
  if (r.kind === "retry-later") expect(http).toBe(503);
  if (r.kind === "not-found") expect(http).toBe(404);
}

const arbPrev: fc.Arbitrary<SlipDisplay | undefined> = fc.option(
  fc.tuple(arbStatusBody, arbNow).map(([{ http, body }, now]) => slipDisplay(undefined, parseStatusResponse(http, body), now)),
  { nil: undefined },
);

describe("request slip", () => {
  it("Property 4: the slip echoes status and reason from the response and never invents one", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.oneof(arbSubmit, arbStatus, arbJunk), arbPrev, arbNow, (isSubmit, { http, body }, prev, now) => {
        const r = isSubmit ? parseSubmitResponse(http, body) : parseStatusResponse(http, body);
        knownShape(r, http, body);
        const d = slipDisplay(prev, r, now);
        if (r.kind === "submitted" || r.kind === "status") {
          expect(d.status).toBe(r.status);
          expect(d.reason).toBe(r.kind === "status" ? r.reason : r.status === "rejected" ? r.reason : undefined);
          expect(d.statusText).toBe(SLIP_STATUS_TEXT[r.status]);
          expect(d.airsIn).toBe(r.kind === "submitted" ? (body as { airsIn?: string }).airsIn : undefined);
          expect(d.reasonText).toBe(d.reason ? rejectReasonText(d.reason, d.airsIn) : undefined);
          if (r.kind === "status" && r.status === "scheduled") expect(d.minutesUntil).toBe(Math.max(0, Math.ceil((r.airedMs! - now) / 60_000)));
          else expect(d.minutesUntil).toBeUndefined();
        }
        if (r.kind === "network" || r.kind === "retry-later") {
          expect(d.status).toBe(prev?.status);
          expect(d.reason).toBe(prev?.reason);
          expect(d.reasonText).toBe(prev?.reasonText);
          expect(d.keepForm).toBe(true);
          expect(d.message).toBe(r.kind === "network" ? "request-network" : "request-retry-later");
        }
        if (r.kind === "not-found") {
          expect(d.clearTracked).toBe(true);
          expect(d.message).toBe("request-not-found");
        }
        expect(d.poll).toBe(d.status === "queued" || d.status === "scheduled");
        if (d.status === "scheduled" && d.airedMs !== undefined) expect(d.minutesUntil).toBe(Math.max(0, Math.ceil((d.airedMs - now) / 60_000)));
      }),
      { numRuns: NUM_RUNS * 5 },
    );
  });

  it("Property 4 (shape): bodies that do not match the documented route shapes parse to network", () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.integer({ min: 100, max: 599 }), (body, http) => {
        const okSubmit =
          ((http === 200 || http === 201) && (body as { status?: unknown })?.status === "queued") ||
          (http >= 400 && http < 500 && (body as { status?: unknown })?.status === "rejected") ||
          http === 503;
        if (!okSubmit) expect(parseSubmitResponse(http, body)).toEqual({ kind: "network" });
        if (http !== 200 && http !== 404 && http !== 503) expect(parseStatusResponse(http, body)).toEqual({ kind: "network" });
      }),
      { numRuns: NUM_RUNS * 3 },
    );
  });
});
