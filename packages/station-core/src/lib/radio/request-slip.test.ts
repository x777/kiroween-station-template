// Regression for the Property 4 counterexample: a queued body with an invented reason.
import { describe, expect, it } from "vitest";
import { parseSubmitResponse } from "./request-slip";

describe("parseSubmitResponse regression", () => {
  it("a queued body that carries a reason is not the documented shape and parses to network", () => {
    expect(parseSubmitResponse(200, { status: "queued", reason: "nope", requestId: "ok_id_123" })).toEqual({ kind: "network" });
    expect(parseSubmitResponse(201, { status: "queued", requestId: "ok_id_123" })).toEqual({ kind: "submitted", status: "queued", requestId: "ok_id_123" });
  });
});
