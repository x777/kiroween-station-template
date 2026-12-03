// Feature: local-ollama, Property 2: never an excluded model; the largest fitting installed model wins
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { OLLAMA_CATALOG, eligibility, selectOllamaModel } from "./ollama-select";
import { arbHardware, arbInstalledList } from "./testing/ollama-arbitraries";

describe("selectOllamaModel", () => {
  it("Property 2: the choice is eligible, and installed whenever an eligible installed model fits", () => {
    fc.assert(
      fc.property(arbHardware, arbInstalledList, (hw, installed) => {
        const sel = selectOllamaModel(hw, installed);
        const fitting = installed.filter((m) => eligibility(m) === "ok" && m.sizeBytes <= sel.budget.bytes);
        if (!sel.ok) {
          ok(fitting.length === 0, "returned no selection although an installed model fits");
          ok(OLLAMA_CATALOG.every((c) => c.sizeBytes > sel.budget.bytes), "returned no selection although a catalog model fits");
          return;
        }
        ok(!/(abliterat|heretic|uncensor|nsfw|jailbreak)/i.test(sel.model), () => `unsafe variant chosen: ${sel.model}`);
        ok(!/(^|[:-])cloud$/i.test(sel.model), () => `remote model chosen: ${sel.model}`);
        if (fitting.length) {
          ok(sel.source === "installed", "catalog chosen although an installed model fits");
          const chosen = installed.find((m) => m.name === sel.model);
          ok(!!chosen && eligibility(chosen) === "ok", () => `chosen ${sel.model} is not an eligible installed model`);
          ok(fitting.every((m) => m.sizeBytes <= sel.sizeBytes), "a larger fitting installed model was skipped");
        } else {
          ok(sel.source === "catalog", "installed source without a fitting installed model");
          ok(OLLAMA_CATALOG.some((c) => c.name === sel.model), () => `${sel.model} is not in the catalog`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
