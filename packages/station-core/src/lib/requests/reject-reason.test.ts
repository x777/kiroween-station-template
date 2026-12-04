import { describe, expect, it } from "vitest";
import * as C from "./constants";
import { REJECT_REASONS, REJECT_REASON_TEXT, isRejectReason, rejectReasonText } from "./reject-reason";

const BLAME = ["you failed", "your fault", "invalid", "error", "illegal", "wrong", "bad request", "forbidden", "denied", "you broke"];

describe("Reject_Reason_Vocabulary (Req 5.11)", () => {
  it("has the eleven documented codes", () => {
    expect(REJECT_REASONS.filter((r) => r !== "off_block").sort()).toEqual(
      [
        "malformed_request", "name_missing", "name_too_long", "name_disallowed", "message_too_long",
        "message_disallowed", "not_in_catalog", "rate_limited", "queue_full", "expired", "read_failed",
      ].sort(),
    );
  });

  it("adds off_block, which names the show a record airs in when it is known", () => {
    expect(REJECT_REASONS).toContain("off_block");
    expect(new Set(REJECT_REASONS).size).toBe(REJECT_REASONS.length);
    expect(rejectReasonText("off_block")).toBe(REJECT_REASON_TEXT.off_block);
    expect(rejectReasonText("off_block", "Afternoons with Ada")).toBe(
      "That record belongs to another programme. It airs in Afternoons with Ada. Pick one from the current show.",
    );
    expect(rejectReasonText("queue_full", "Afternoons with Ada")).toBe(REJECT_REASON_TEXT.queue_full);
  });

  it.each(REJECT_REASONS)("%s has non-empty, blame-free station text", (code) => {
    const text = REJECT_REASON_TEXT[code];
    expect(text.trim().length).toBeGreaterThan(10);
    for (const w of BLAME) expect(text.toLowerCase()).not.toContain(w);
  });

  it("isRejectReason accepts only vocabulary codes", () => {
    for (const c of REJECT_REASONS) expect(isRejectReason(c)).toBe(true);
    for (const x of ["", "EXPIRED", "unknown", "toString", "__proto__", 1, null, undefined, {}]) expect(isRejectReason(x)).toBe(false);
  });

  it("constants equal the design values", () => {
    expect({
      DISPLAY_NAME_MAX: C.DISPLAY_NAME_MAX,
      DEDICATION_MAX: C.DEDICATION_MAX,
      REQUEST_TTL_MS: C.REQUEST_TTL_MS,
      AIR_LEAD_MS: C.AIR_LEAD_MS,
      RATE_LIMIT_COUNT: C.RATE_LIMIT_COUNT,
      NETWORK_RATE_LIMIT_COUNT: C.NETWORK_RATE_LIMIT_COUNT,
      RATE_LIMIT_WINDOW_MS: C.RATE_LIMIT_WINDOW_MS,
      QUEUE_CAPACITY: C.QUEUE_CAPACITY,
      AIR_LOG_RETENTION_MS: C.AIR_LOG_RETENTION_MS,
      RECORD_TTL_MS: C.RECORD_TTL_MS,
      MAX_BODY_BYTES: C.MAX_BODY_BYTES,
      STORE_WRITE_RETRIES: C.STORE_WRITE_RETRIES,
      DEAD_AIR_BOUND_MS: C.DEAD_AIR_BOUND_MS,
    }).toEqual({
      DISPLAY_NAME_MAX: 32,
      DEDICATION_MAX: 200,
      REQUEST_TTL_MS: 1_800_000,
      AIR_LEAD_MS: 90_000,
      RATE_LIMIT_COUNT: 3,
      NETWORK_RATE_LIMIT_COUNT: 10,
      RATE_LIMIT_WINDOW_MS: 3_600_000,
      QUEUE_CAPACITY: 20,
      AIR_LOG_RETENTION_MS: 3_600_000,
      RECORD_TTL_MS: 86_400_000,
      MAX_BODY_BYTES: 2048,
      STORE_WRITE_RETRIES: 3,
      DEAD_AIR_BOUND_MS: 2000,
    });
  });
});
