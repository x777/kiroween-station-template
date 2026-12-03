// Feature: ai-dj-tts, Property 1: Persona_Loader accepts exactly the complete persona files
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { parsePersona } from "./persona";
import { arbPersona, arbWords, sentence } from "./testing/arbitraries";

const REQUIRED = ["personaId", "blockId", "displayName", "tone", "styleRules", "maxWords", "fallbackLines", "requestRead", "voices"] as const;
const WRONG: Record<(typeof REQUIRED)[number], unknown[]> = {
  personaId: [7, null, "", []],
  blockId: ["noon", 1, null],
  displayName: [false, "", {}],
  tone: [3, ""],
  styleRules: ["be kind", [], [1], {}],
  maxWords: ["70", 70.5, null],
  fallbackLines: ["line", [], 1],
  requestRead: ["read", [], 2],
  voices: ["piper", [], 3],
};

const arbBlock = fc.constantFrom("evening" as const, "late-night" as const);
const arbPersonaAny = arbBlock.chain((b) => arbPersona(b));

type Mutation =
  | { type: "remove"; field: (typeof REQUIRED)[number] }
  | { type: "wrong"; field: (typeof REQUIRED)[number]; value: unknown }
  | { type: "maxWords"; value: number }
  | { type: "short-line"; words: string[] };

const arbMutation: fc.Arbitrary<Mutation> = fc.oneof(
  fc.constantFrom(...REQUIRED).map((field) => ({ type: "remove" as const, field })),
  fc.constantFrom(...REQUIRED).chain((field) => fc.constantFrom(...WRONG[field]).map((value) => ({ type: "wrong" as const, field, value }))),
  fc.oneof(fc.constant(19), fc.constant(113), fc.integer({ min: -5, max: 19 }), fc.integer({ min: 113, max: 400 })).map((value) => ({ type: "maxWords" as const, value })),
  arbWords(1, 19).map((words) => ({ type: "short-line" as const, words })),
);

describe("parsePersona", () => {
  it("Property 1: accepts complete persona files and names the changed field otherwise", () => {
    fc.assert(
      fc.property(arbPersonaAny, arbMutation, fc.constantFrom<("piper" | "cloudflare" | "mock")[]>([], ["mock"], ["piper"], ["piper", "cloudflare"]), (persona, mutation, inUse) => {
        const file = `content/personas/${persona.personaId}.json`;
        const good = parsePersona(file, structuredClone(persona), inUse);
        ok(good.ok, () => `valid persona rejected: ${JSON.stringify(!good.ok && good.errors)}`);

        const json = structuredClone(persona) as unknown as Record<string, unknown>;
        let field: string;
        if (mutation.type === "remove") {
          delete json[mutation.field];
          field = mutation.field;
        } else if (mutation.type === "wrong") {
          json[mutation.field] = mutation.value;
          field = mutation.field;
        } else if (mutation.type === "maxWords") {
          json.maxWords = mutation.value;
          field = "maxWords";
        } else {
          (json.fallbackLines as Record<string, string[]>).intro = [sentence(mutation.words)];
          field = "fallbackLines.intro";
        }
        const bad = parsePersona(file, json, inUse);
        ok(!bad.ok, () => `mutation ${JSON.stringify(mutation)} accepted`);
        ok(
          bad.errors.some((e) => e.file === file && e.field !== undefined && (e.field === field || e.field.startsWith(`${field}.`) || e.field.startsWith(`${field}[`))),
          () => `no error names ${field}: ${JSON.stringify(bad.errors)}`,
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
