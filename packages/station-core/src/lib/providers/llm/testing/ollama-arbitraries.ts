// fast-check arbitraries for local-ollama properties.
import fc from "fast-check";
import type { HardwareProfile, InstalledModel } from "../ollama-select";

const GB = 1e9;

export const arbHardware: fc.Arbitrary<HardwareProfile> = fc.record({
  totalRamBytes: fc.integer({ min: 0, max: 256 }).map((g) => g * GB),
  cpuCores: fc.integer({ min: 1, max: 64 }),
  gpus: fc.array(
    fc.record({ name: fc.constantFrom("GPU A", "GPU B"), vramBytes: fc.integer({ min: 0, max: 48_000 }).map((m) => m * 2 ** 20) }),
    { maxLength: 3 },
  ),
  unifiedMemory: fc.boolean(),
});

const arbBase = fc.constantFrom("qwen3", "mistral", "gemma4", "lfm3", "llama3.2", "bge-m3", "nomic-embed-text", "phi4");
const arbTag = fc.constantFrom("latest", "8b", "1.7b", "cloud", "abliterated", "q4", "heretic-9b");

export const arbInstalled: fc.Arbitrary<InstalledModel> = fc
  .record({
    base: arbBase,
    tag: arbTag,
    sizeBytes: fc.oneof(fc.integer({ min: 1, max: 40_000 }).map((m) => m * 1e6), fc.constantFrom(0, -1, Number.NaN)),
    capabilities: fc.option(fc.subarray(["completion", "tools", "thinking", "embedding", "vision"]), { nil: undefined }),
    remote: fc.option(fc.boolean(), { nil: undefined }),
  })
  .map(({ base, tag, ...rest }) => {
    const m: InstalledModel = { name: `${base}:${tag}`, sizeBytes: rest.sizeBytes };
    if (rest.capabilities) m.capabilities = rest.capabilities;
    if (rest.remote !== undefined) m.remote = rest.remote;
    return m;
  });

/** Unique names, as Ollama lists each model once. */
export const arbInstalledList = fc.uniqueArray(arbInstalled, { selector: (m) => m.name, maxLength: 12 });
