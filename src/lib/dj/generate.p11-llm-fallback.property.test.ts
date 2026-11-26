// Feature: ai-dj-tts, Property 11: LLM failure or rejected copy falls back to the persona line
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { validateCopy } from "./copy-validator";
import { arbGenCase, callsBySegment, runCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 11: failed or rejected copy becomes a Fallback_Line with every code recorded", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        const { out, llm } = await runCase(c);
        const rows = new Map(out.manifest.segments.map((r) => [r.segmentId, r]));
        const planById = new Map(c.input.plan.map((p) => [p.segmentId, p]));
        for (const { entry, calls } of callsBySegment(out, llm)) {
          const last = calls[calls.length - 1]!;
          const item = planById.get(entry.segmentId)!;
          const persona = c.personas.find((p) => p.personaId === item.personaId)!;
          let expectedCodes: string[] = [];
          if (!last.result.ok) expectedCodes = [last.result.code];
          else {
            const v = validateCopy(last.result.text, last.prompt, c.input.rules);
            if (!v.ok) expectedCodes = v.violations.map((x) => x.code);
            else continue;
          }
          ok(entry.llm === "fallback" && entry.validation === "fallback", () => `${entry.segmentId}: not marked as fallback`);
          for (const code of expectedCodes) ok(entry.codes.some((x) => x.code === code), () => `${entry.segmentId}: missing code ${code}`);
          const row = rows.get(entry.segmentId);
          if (entry.outcome === "written") {
            ok(row !== undefined, "written row missing");
            ok((persona.fallbackLines[item.kind] ?? []).includes(row!.text), () => `${entry.segmentId}: text is not a fallback line`);
            ok(row!.generator?.llm === "fallback", () => `${entry.segmentId}: generator.llm is ${row!.generator?.llm}`);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
