// Feature: ai-dj-tts, Property 2: Persona and Block_Config cross-check is exact
import fc from "fast-check";
import { describe, it } from "vitest";
import type { BlockId } from "../scheduler/types";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { checkPersonas, personaFileName } from "./persona";
import { arbPersona, blockConfigWith } from "./testing/arbitraries";

const ID_POOL = ["evening-host", "late-night-host", "guest-host", "spare-host"];
const arbBlock = fc.constantFrom<BlockId>("evening", "late-night");

const arbCase = fc
  .record({
    evening: fc.constantFrom(...ID_POOL),
    late: fc.constantFrom(...ID_POOL),
    personas: fc.uniqueArray(fc.record({ id: fc.constantFrom(...ID_POOL), block: arbBlock }), { selector: (p) => p.id, maxLength: 4 }),
  })
  .chain((g) =>
    fc.record({
      config: fc.constant(blockConfigWith({ startHhMm: "23:00", endHhMm: "03:00" }, { evening: g.evening, "late-night": g.late })),
      personas: fc.tuple(...g.personas.map((p) => arbPersona(p.block, p.id))),
    }),
  );

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");

describe("checkPersonas", () => {
  it("Property 2: missing-persona and block-mismatch errors are exact", () => {
    fc.assert(
      fc.property(arbCase, ({ config, personas }) => {
        const errors = checkPersonas(personas, config);
        const missingExpected = [...new Set(config.blocks.map((b) => b.personaId).filter((id) => !personas.some((p) => p.personaId === id)))];
        const mismatchExpected = personas
          .filter((p) => {
            const assigned = config.blocks.filter((b) => b.personaId === p.personaId);
            return assigned.length > 0 && !assigned.some((b) => b.blockId === p.blockId);
          })
          .map((p) => p.personaId);
        const missing = errors.filter((e) => e.code === "missing-persona").map((e) => e.file);
        const mismatch = errors.filter((e) => e.code === "block-mismatch").map((e) => e.file);
        ok(sameSet(missing, missingExpected.map(personaFileName)), () => `missing ${missing} vs ${missingExpected}`);
        ok(sameSet(mismatch, mismatchExpected.map(personaFileName)), () => `mismatch ${mismatch} vs ${mismatchExpected}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
