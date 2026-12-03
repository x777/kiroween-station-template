import { describe, expect, it } from "vitest";
import { advance } from "./advance";
import { RECORD_TTL_MS } from "./constants";
import { emptyState } from "./store";
import { START, TRACK_A, baseSchedule, selectorCtx } from "./testing/fixtures";
import type { AirAssignment, RequestRecord2, RequestState } from "./types";

const rec = (id: string, submittedMs: number, over: Partial<RequestRecord2> = {}): RequestRecord2 => ({
  requestId: id, listenerKey: `l-${id}`, networkKey: "n", trackFile: TRACK_A, displayName: "Ada", dedication: "", submittedMs, ...over,
});
const asg = (id: string, airedMs: number): AirAssignment => ({
  requestId: id, airedMs, blockId: "evening", personaId: "evening-host", readText: "x", readDurationMs: 9000, trackFile: TRACK_A, assignedMs: airedMs - 100_000,
});
const state = (records: RequestRecord2[], assignments: AirAssignment[] = []): RequestState => ({
  ...emptyState(),
  records: Object.fromEntries(records.map((r) => [r.requestId, r])),
  airLog: { assignments },
});

describe("advance", () => {
  it("deletes records and assignments 24 h after the later of submission and Aired_Time (Req 9.7)", () => {
    const sub = START - 2 * RECORD_TTL_MS;
    const aired = sub + 600_000;
    const s = state([rec("a", sub), rec("b", sub, { rejectReason: "name_missing" })], [asg("a", aired)]);
    const justBefore = advance(s, baseSchedule(), aired + RECORD_TTL_MS - 1, selectorCtx()).state;
    expect(Object.keys(justBefore.records)).toEqual(["a"]);
    expect(justBefore.airLog.assignments.map((x) => x.requestId)).toEqual(["a"]);
    const at = advance(s, baseSchedule(), aired + RECORD_TTL_MS, selectorCtx()).state;
    expect(at.records).toEqual({});
    expect(at.airLog.assignments).toEqual([]);
  });

  it("stores a selector rejection on the record and appends new assignments", () => {
    const t = START + 10_000;
    const out = advance(state([rec("bad", t - 100, { trackFile: "public/audio/music/nope.wav" }), rec("good", t - 50)]), baseSchedule(), t, selectorCtx());
    expect(out.rejections).toEqual([{ requestId: "bad", reason: "not_in_catalog" }]);
    expect(out.state.records.bad!.rejectReason).toBe("not_in_catalog");
    expect(out.newAssignments.map((a) => a.requestId)).toEqual(["good"]);
    expect(out.state.airLog.assignments).toEqual(out.newAssignments);
  });
});
