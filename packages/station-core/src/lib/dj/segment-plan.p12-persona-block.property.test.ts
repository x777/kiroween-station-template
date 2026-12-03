// Feature: ai-dj-tts, Property 12: Persona matches the Program_Block for every planned and written segment
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { checkPersonas } from "./persona";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("Segment_Plan and generator", () => {
  it("Property 12: plan items and written rows carry the persona Block_Config assigns to their block", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        ok(checkPersonas(c.personas, c.blockConfig).length === 0, "generated personas must pass checkPersonas");
        const personaOf = (blockId: string) => c.blockConfig.blocks.find((b) => b.blockId === blockId)!.personaId;
        const plan = c.input.plan;
        for (const item of plan) {
          ok(item.personaId === personaOf(item.blockId), () => `${item.segmentId}: persona ${item.personaId} on ${item.blockId}`);
          if (item.kind === "hand-off") ok(item.blockId === "late-night" && item.personaId === "late-night-host", "hand-off outside late-night");
          if (item.kind === "station-ident") ok(item.allowedMentions.length === 0, "station-ident with mentions");
        }
        for (const p of c.personas) {
          for (const kind of ["intro", "back-announce", "station-ident"] as const) {
            ok(plan.some((i) => i.personaId === p.personaId && i.kind === kind), () => `${p.personaId} has no ${kind}`);
          }
        }
        ok(plan.some((i) => i.personaId === "late-night-host" && i.kind === "hand-off"), "no hand-off planned");

        const { out } = await runCase(c);
        const planIds = new Set(plan.map((p) => p.segmentId));
        for (const row of out.manifest.segments.filter((r) => planIds.has(r.segmentId))) {
          ok(row.personaId === personaOf(row.blockId), () => `${row.segmentId}: written with ${row.personaId} on ${row.blockId}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
