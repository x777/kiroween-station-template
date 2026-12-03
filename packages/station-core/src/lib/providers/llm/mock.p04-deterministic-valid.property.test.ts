// Feature: ai-dj-tts, Property 4: Mock_LlmProvider is deterministic and always valid
import fc from "fast-check";
import { describe, it } from "vitest";
import { validateCopy } from "../../dj/copy-validator";
import { arbCopyPrompt } from "../../dj/testing/arbitraries";
import { committedContent } from "../../../test/dj-content";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { MockLlmProvider } from "./mock";

const { rules } = committedContent();

describe("MockLlmProvider", () => {
  it("Property 4: identical prompts give identical copy that the validator accepts", async () => {
    const mock = new MockLlmProvider();
    await fc.assert(
      fc.asyncProperty(arbCopyPrompt, async (prompt) => {
        const a = await mock.generate(prompt);
        const b = await mock.generate(structuredClone(prompt));
        ok(a.ok && b.ok && a.text === b.text, "mock is not deterministic");
        const v = validateCopy(a.text, prompt, rules);
        ok(v.ok, () => `mock copy rejected: ${a.text} ${JSON.stringify(!v.ok && v.violations)}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
