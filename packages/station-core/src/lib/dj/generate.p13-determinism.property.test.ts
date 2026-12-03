// Feature: ai-dj-tts, Property 13: Generation is deterministic
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MockLlmProvider } from "../providers/llm/mock";
import { MockTtsProvider } from "../providers/tts/mock";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { runGeneration } from "./generate";
import { serializeDjSegmentManifest } from "./manifest-codec";
import { buildSegmentPlan } from "./segment-plan";
import { arbGenCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 13: two mock runs give identical plans, scripts, manifests, licenses and reports", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, fc.string({ maxLength: 8 }), async (c, seed) => {
        const planOf = () =>
          buildSegmentPlan({ personas: c.personas, blockConfig: c.blockConfig, playlist: { entries: [] }, licenses: indexManifest(c.input.licenses), seed });
        const plan1 = planOf();
        const plan2 = planOf();
        expect(plan2).toEqual(plan1);
        const run = () =>
          runGeneration(structuredClone({ ...c.input, plan: plan1, seed }), {
            llm: new MockLlmProvider(),
            tts: new MockTtsProvider(),
            now: () => 0,
            sleep: async () => {},
            log: () => {},
          });
        const a = await run();
        const b = await run();
        expect(b).toEqual(a);
        ok(serializeDjSegmentManifest(a.manifest) === serializeDjSegmentManifest(b.manifest), "serialized manifests differ");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
