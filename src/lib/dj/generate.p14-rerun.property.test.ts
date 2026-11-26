// Feature: ai-dj-tts, Property 14: Reruns update in place and keep foreign rows
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 14: a rerun on its own output is idempotent, ids are unique, foreign rows are untouched", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        const first = await runCase(c);
        const second = await runCase({ ...c, input: { ...c.input, existing: first.out.manifest, licenses: first.out.licenses } });
        expect(second.out.manifest).toEqual(first.out.manifest);
        expect(second.out.licenses).toEqual(first.out.licenses);
        ok(second.out.filesToDelete.length === 0, "rerun deleted files");
        const ids = first.out.manifest.segments.map((r) => r.segmentId);
        ok(new Set(ids).size === ids.length, "duplicate segment ids");
        const planIds = new Set(c.input.plan.map((p) => p.segmentId));
        for (const row of c.input.existing.segments.filter((r) => !planIds.has(r.segmentId))) {
          expect(first.out.manifest.segments.find((r) => r.segmentId === row.segmentId)).toEqual(row);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
