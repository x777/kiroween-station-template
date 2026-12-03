import fc from "fast-check";
import { describe, it } from "vitest";
import { occurrencesOf } from "@station/core/lib/scheduler/build-schedule";
import { LATE_NIGHT_OVERRUN_MS } from "@station/core/lib/scheduler/constants";
import { NUM_RUNS, insideLate, isPlayableInSchedule, lateOccurrence, ok } from "@station/core/lib/scheduler/testing/helpers";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { applyAirLog } from "./overlay";
import { arbOverlayCase } from "./testing/arbitraries";

describe("Air_Log_Overlay", () => {
  // Feature: listener-requests, Property 15: Overlay structural invariants
  it("Property 15: on-air Schedule is contiguous, has no gap over the dead-air bound and keeps block occurrences and late-night rules", () => {
    let applied = 0;
    fc.assert(
      fc.property(arbOverlayCase, (c) => {
        const cfg = c.inputs.blockConfig;
        const out = applyAirLog(c.schedule, c.airLog, { licenses: c.licenses, blockConfig: cfg, playlist: c.inputs.playlist });
        if (out.items.some((it) => it.segmentId?.startsWith("request-"))) applied++;
        const items = out.items;
        ok(items[0]?.startMs === c.schedule.items[0]?.startMs, "start moved");
        ok(items.at(-1)?.endMs === c.schedule.items.at(-1)?.endMs, "end moved");
        let gapStart: number | null = null;
        items.forEach((it, i) => {
          ok(it.durationMs > 0 && it.endMs === it.startMs + it.durationMs, () => `${it.id}: bad duration`);
          if (i > 0) ok(it.startMs === items[i - 1]!.endMs, () => `${it.id}: not contiguous`);
          if (isPlayableInSchedule(it)) gapStart = null;
          else {
            gapStart ??= it.startMs;
            ok(it.endMs - gapStart <= DEAD_AIR_BOUND_MS, () => `${it.id}: dead air ${it.endMs - gapStart!} ms`);
          }
          // broadcast-engine Property 15 rules still hold.
          const inside = insideLate(it.startMs, cfg);
          ok(it.blockId === (inside ? "late-night" : "evening"), () => `${it.id}: block ${it.blockId}, inside=${inside}`);
          if (it.blockId === "late-night") {
            ok(it.endMs <= lateOccurrence(it.startMs, cfg).endMs + (cfg.lateNightOverrunMs ?? LATE_NIGHT_OVERRUN_MS), () => `${it.id}: overruns`);
          }
        });
        ok(JSON.stringify(occurrencesOf(items)) === JSON.stringify(occurrencesOf(c.schedule.items)), "block occurrences changed");
      }),
      { numRuns: NUM_RUNS },
    );
    ok(applied > 0, "no run applied an assignment");
  }, 60_000);
});
