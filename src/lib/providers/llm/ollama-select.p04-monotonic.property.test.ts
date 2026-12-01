// Feature: local-ollama, Property 4: more RAM or VRAM never picks a smaller model
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../../scheduler/testing/helpers";
import { memoryBudget, selectOllamaModel, type HardwareProfile } from "./ollama-select";
import { arbHardware, arbInstalledList } from "./testing/ollama-arbitraries";

const grow = (hw: HardwareProfile, ramExtra: number, vramExtra: number, gpuIndex: number): HardwareProfile => ({
  ...hw,
  totalRamBytes: hw.totalRamBytes + ramExtra,
  gpus: hw.gpus.map((g, i) => (i === gpuIndex % Math.max(1, hw.gpus.length) ? { ...g, vramBytes: g.vramBytes + vramExtra } : g)),
});

describe("selectOllamaModel", () => {
  it("Property 4: growing RAM or VRAM never shrinks the budget or the chosen size", () => {
    fc.assert(
      fc.property(
        arbHardware,
        arbInstalledList,
        fc.integer({ min: 0, max: 64 }).map((g) => g * 1e9),
        fc.integer({ min: 0, max: 24_000 }).map((m) => m * 2 ** 20),
        fc.nat(),
        (hw, installed, ramExtra, vramExtra, gpuIndex) => {
          const bigger = grow(hw, ramExtra, vramExtra, gpuIndex);
          ok(memoryBudget(bigger).bytes >= memoryBudget(hw).bytes, "budget shrank");
          const a = selectOllamaModel(hw, installed);
          const b = selectOllamaModel(bigger, installed);
          if (a.ok) {
            ok(b.ok, "selection lost after adding memory");
            if (b.ok) ok(b.sizeBytes >= a.sizeBytes, () => `${b.model} (${b.sizeBytes}) smaller than ${a.model} (${a.sizeBytes})`);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
