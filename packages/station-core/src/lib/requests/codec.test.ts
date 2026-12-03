import { describe, expect, it } from "vitest";
import { RequestParseError, parseAirLog, parseRequestRecord } from "./codec";

const record = {
  requestId: "abc",
  listenerKey: "l",
  networkKey: "n",
  trackFile: "public/audio/music/a.mp3",
  displayName: "Ada",
  dedication: "",
  submittedMs: 1,
};
const assignment = {
  requestId: "abc",
  airedMs: 10,
  blockId: "evening",
  personaId: "evening-host",
  readText: "Hello",
  readDurationMs: 9000,
  trackFile: "public/audio/music/a.mp3",
  assignedMs: 1,
};

function fieldOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(RequestParseError);
    return (e as RequestParseError).field ?? "(none)";
  }
  throw new Error("expected a RequestParseError");
}

describe("Request_Codec parse errors (Req 9.8)", () => {
  it("invalid JSON", () => {
    expect(fieldOf(() => parseRequestRecord("{nope"))).toBe("(none)");
    expect(() => parseAirLog("[")).toThrow(/invalid JSON/);
  });

  it("missing field", () => {
    const { displayName: _omit, ...rest } = record;
    void _omit;
    expect(fieldOf(() => parseRequestRecord(JSON.stringify(rest)))).toBe("displayName");
  });

  it("wrong type", () => {
    expect(fieldOf(() => parseRequestRecord(JSON.stringify({ ...record, submittedMs: "1" })))).toBe("submittedMs");
    expect(fieldOf(() => parseAirLog(JSON.stringify({ assignments: [assignment, { ...assignment, airedMs: 1.5 }] })))).toBe("assignments[1].airedMs");
  });

  it("unknown Reject_Reason", () => {
    expect(fieldOf(() => parseRequestRecord(JSON.stringify({ ...record, rejectReason: "nope" })))).toBe("rejectReason");
  });

  it("unknown block id", () => {
    expect(fieldOf(() => parseAirLog(JSON.stringify({ assignments: [{ ...assignment, blockId: "morning" }] })))).toBe("assignments[0].blockId");
  });

  it("accepts valid input and drops unknown keys", () => {
    expect(parseRequestRecord(JSON.stringify({ ...record, extra: 1 }))).toEqual(record);
  });
});
