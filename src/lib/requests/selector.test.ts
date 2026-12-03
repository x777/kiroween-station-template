import { describe, expect, it } from "vitest";
import type { Persona } from "@station/core/lib/dj/types";
import { AIR_LEAD_MS, REQUEST_TTL_MS } from "./constants";
import { selectRequests } from "./selector";
import { START, TRACK_A, baseSchedule, selectorCtx } from "./testing/fixtures";
import type { RequestRecord2 } from "./types";

const rec = (id: string, submittedMs: number, over: Partial<RequestRecord2> = {}): RequestRecord2 => ({
  requestId: id,
  listenerKey: `l-${id}`,
  networkKey: "n",
  trackFile: TRACK_A,
  displayName: "Ada",
  dedication: "",
  submittedMs,
  ...over,
});

const longPersonas = (): Persona[] =>
  selectorCtx().personas.map((p) => ({
    ...p,
    requestRead: {
      ...p.requestRead,
      withoutDedication: [`{name} asked for {title} by {artist}. ${"and the lamp stays warm ".repeat(40)}`],
      withDedication: [`{name} wrote {dedication}. ${"and the lamp stays warm ".repeat(40)}`],
    },
  }));

const run = (active: RequestRecord2[], t: number, over: Partial<ReturnType<typeof selectorCtx>> = {}) =>
  selectRequests({ ...selectorCtx(), ...over, active, airLog: { assignments: [] }, baseSchedule: baseSchedule(), stationTime: t });

describe("selectRequests examples (Req 6.1, 6.7, 6.8)", () => {
  it("assigns the earliest eligible slot after the lead time, oldest request first", () => {
    const t = START + 10_000;
    const sel = run([rec("b", t - 1000), rec("a", t - 1000), rec("c", t - 5000)], t);
    expect(sel.rejections).toEqual([]);
    expect(sel.assignments.map((a) => a.requestId)).toEqual(["c", "a", "b"]);
    expect(sel.assignments[0]!.airedMs).toBeGreaterThanOrEqual(t + AIR_LEAD_MS);
    expect(sel.assignments[0]!.readText).toContain("Ada");
  });

  it("rejects with read_failed when the read is too long", () => {
    const t = START + 10_000;
    expect(run([rec("a", t - 1000)], t, { personas: longPersonas() }).rejections).toEqual([{ requestId: "a", reason: "read_failed" }]);
  });

  it("frees the slot after a read_failed (copy-rejected) so the next request takes it", () => {
    const t = START + 10_000;
    const alone = run([rec("b", t - 500)], t);
    // "Zorblax" is a banned term in the test content rules, so the composer rejects the copy.
    const sel = run([rec("a", t - 1000, { displayName: "Zorblax" }), rec("b", t - 500)], t);
    expect(sel.rejections).toEqual([{ requestId: "a", reason: "read_failed" }]);
    expect(sel.assignments.map((a) => [a.requestId, a.airedMs])).toEqual([["b", alone.assignments[0]!.airedMs]]);
  });

  it("rejects with read_failed when no persona exists for the block (no-persona)", () => {
    expect(run([rec("a", START)], START, { personas: [] }).rejections).toEqual([{ requestId: "a", reason: "read_failed" }]);
  });

  it("rejects a non-catalog track with not_in_catalog", () => {
    expect(run([rec("a", START, { trackFile: "public/audio/music/nope.wav" })], START).rejections).toEqual([{ requestId: "a", reason: "not_in_catalog" }]);
  });

  it("leaves a request queued when its TTL ends before any eligible slot", () => {
    const t = START + 30 * 120_000;
    // Submitted almost TTL ago: the next slot after the lead time is past its TTL.
    const sel = run([rec("a", t - REQUEST_TTL_MS + 60_000)], t);
    expect(sel).toEqual({ assignments: [], rejections: [] });
  });
});
