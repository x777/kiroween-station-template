import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, insideLate, ok } from "@station/core/lib/scheduler/testing/helpers";
import { applyAirLog } from "./overlay";
import { arbOverlayCase } from "./testing/arbitraries";

describe("Air_Log_Overlay", () => {
  // Feature: listener-requests, Property 16: Overlay persona agreement
  it("Property 16: every request-read item carries the persona of the block that contains its start", () => {
    fc.assert(
      fc.property(arbOverlayCase, (c) => {
        const cfg = c.inputs.blockConfig;
        const out = applyAirLog(c.schedule, c.airLog, { licenses: c.licenses, blockConfig: cfg, playlist: c.inputs.playlist });
        for (const it of out.items) {
          if (!it.segmentId?.startsWith("request-")) continue;
          const block = insideLate(it.startMs, cfg) ? "late-night" : "evening";
          const persona = cfg.blocks.find((b) => b.blockId === block)!.personaId;
          ok(it.blockId === block && it.personaId === persona, () => `${it.id}: ${it.blockId}/${it.personaId}, expected ${block}/${persona}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
