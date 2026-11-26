import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { LATE_NIGHT_OVERRUN_MS } from "./constants";
import { PERSONA, arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, insideLate, lateOccurrence, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 15: For all schedules and block configs (including late-night windows that cross midnight UTC), every item whose startMs lies inside the late-night window has blockId: 'late-night', every item whose startMs lies outside has blockId: 'evening', every late-night item starts inside the window, and every late-night item ends no later than the window end plus LATE_NIGHT_OVERRUN_MS.
  it("Property 15: late-night window mapping with overrun bound", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const cfg = inputs.blockConfig;
        const overrun = cfg.lateNightOverrunMs ?? LATE_NIGHT_OVERRUN_MS;
        for (const it of buildSchedule(inputs).schedule.items) {
          const inside = insideLate(it.startMs, cfg);
          ok(it.blockId === (inside ? "late-night" : "evening"), () => `${it.id}: block ${it.blockId}, inside=${inside}`);
          ok(it.personaId === PERSONA[it.blockId], () => `${it.id}: persona ${it.personaId}`);
          if (it.blockId === "late-night") {
            ok(it.endMs <= lateOccurrence(it.startMs, cfg).endMs + overrun, () => `${it.id}: overruns the late-night bound`);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
