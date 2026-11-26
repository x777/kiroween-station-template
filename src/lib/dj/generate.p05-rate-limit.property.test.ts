// Feature: ai-dj-tts, Property 5: Network LLM calls are rate limited
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { LLM_MIN_INTERVAL_MS } from "./constants";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 5: consecutive network LLM calls start at least LLM_MIN_INTERVAL_MS apart", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase.map((c) => ({ ...c, llmName: "groq" as const, network: true })), async (c) => {
        const { llm } = await runCase(c);
        ok(llm.calls.length >= c.input.plan.length, "fewer calls than plan items");
        for (let i = 1; i < llm.calls.length; i++) {
          const gap = llm.calls[i]!.startMs - llm.calls[i - 1]!.startMs;
          ok(gap >= LLM_MIN_INTERVAL_MS, () => `calls ${i - 1} and ${i} are ${gap} ms apart`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
