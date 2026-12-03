import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS } from "@station/core/lib/scheduler/testing/helpers";
import { parseAirLog, parseRequestRecord, serializeAirLog, serializeRequestRecord, sortAssignments } from "./codec";
import { arbAirLog, arbRecord } from "./testing/arbitraries";

const arbValidRecord = arbRecord.filter((r) => r.requestId !== "");
const arbValidLog = arbAirLog.map((l) => ({
  assignments: sortAssignments(l.assignments.map((a) => ({ ...a, personaId: a.personaId || "p", readText: a.readText || "x" }))),
}));

describe("Request_Codec", () => {
  // Feature: listener-requests, Property 21: Codec round-trip
  it("Property 21: parse(serialize(x)) equals x for Request_Records and Air_Logs", () => {
    fc.assert(
      fc.property(arbValidRecord, arbValidLog, (record, log) => {
        expect(parseRequestRecord(serializeRequestRecord(record))).toEqual(record);
        expect(parseAirLog(serializeAirLog(log))).toEqual(log);
        expect(serializeAirLog(parseAirLog(serializeAirLog(log)))).toBe(serializeAirLog(log));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
