// Feature: local-ollama, Property 3: selection does not depend on the order of installed models
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { selectOllamaModel } from "./ollama-select";
import { arbHardware, arbInstalledList } from "./testing/ollama-arbitraries";

describe("selectOllamaModel", () => {
  it("Property 3: shuffling installed models gives the same selection", () => {
    fc.assert(
      fc.property(
        arbHardware,
        arbInstalledList.chain((list) => fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length }))),
        (hw, [a, b]) => {
          const x = JSON.stringify(selectOllamaModel(hw, a));
          const y = JSON.stringify(selectOllamaModel(hw, b));
          ok(x === y, () => `${x} !== ${y}`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
