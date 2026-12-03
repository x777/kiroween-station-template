import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { parseSchedule, serializeSchedule } from "./schedule-json";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("schedule JSON", () => {
  // Feature: broadcast-engine, Property 8: For all schedules, parsing the JSON produced by serialising a schedule yields a schedule deep-equal to the original.
  it("Property 8: JSON round-trip", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const schedule = buildSchedule(inputs).schedule;
        expect(parseSchedule(serializeSchedule(schedule))).toStrictEqual(schedule);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("rejects malformed JSON with a typed error", () => {
    expect(() => parseSchedule("{")).toThrow(/not JSON/);
    expect(() => parseSchedule(JSON.stringify({ date: "2026-11-26", seed: 1, items: [{ id: "x" }] }))).toThrow(/items\[0\]/);
  });
});
