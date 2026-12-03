// Feature: local-ollama, Property 1: the selected model fits the memory budget
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { memoryBudget, selectOllamaModel } from "./ollama-select";
import { arbHardware, arbInstalledList } from "./testing/ollama-arbitraries";

describe("selectOllamaModel", () => {
  it("Property 1: an ok selection is never larger than memoryBudget(hw).bytes", () => {
    fc.assert(
      fc.property(arbHardware, arbInstalledList, (hw, installed) => {
        const sel = selectOllamaModel(hw, installed);
        const budget = memoryBudget(hw);
        ok(sel.budget.bytes === budget.bytes, "selection reports a different budget");
        ok(Number.isFinite(budget.bytes) && budget.bytes >= 0, () => `bad budget ${budget.bytes}`);
        if (sel.ok) ok(sel.sizeBytes <= budget.bytes, () => `${sel.model} (${sel.sizeBytes}) exceeds ${budget.bytes}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
