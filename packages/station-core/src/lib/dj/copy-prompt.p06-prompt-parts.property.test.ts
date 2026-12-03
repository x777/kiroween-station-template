// Feature: ai-dj-tts, Property 6: Copy prompts carry every required part
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { buildContentRules } from "./content-rules";
import { MIN_WORDS_FOR_SEGMENT } from "./constants";
import { buildCopyPrompt, renderPrompt } from "./copy-prompt";
import { PLANNED_KINDS, arbCatalogString, arbPersona, arbWords } from "./testing/arbitraries";
import type { SegmentPlanItem } from "./types";

const arbCase = fc.constantFrom("evening" as const, "late-night" as const).chain((blockId) =>
  arbPersona(blockId).chain((persona) =>
    fc.record({
      persona: fc.constant(persona),
      item: fc.record({
        segmentId: fc.constant("x-01"),
        personaId: fc.constant(persona.personaId),
        blockId: fc.constant(blockId),
        kind: fc.constantFrom(...PLANNED_KINDS),
        index: fc.integer({ min: 1, max: 3 }),
        allowedMentions: fc.uniqueArray(arbCatalogString, { maxLength: 4 }),
        fallbackIndex: fc.nat(3),
        styleRuleIndexes: fc.uniqueArray(fc.integer({ min: 0, max: persona.styleRules.length - 1 }), { maxLength: 3 }),
      }) as fc.Arbitrary<SegmentPlanItem>,
      voiceRules: arbWords(3, 20).map((w) => `# Rules\n${w.join(" ")}`),
      terms: fc.uniqueArray(arbWords(1, 2).map((w) => w.join(" ")), { maxLength: 4 }),
      maxWords: fc.integer({ min: 1, max: 112 }),
    }),
  ),
);

describe("Copy_Prompt", () => {
  it("Property 6: the rendered prompt carries persona, kind, mentions, word limit and rules", () => {
    fc.assert(
      fc.property(arbCase, ({ persona, item, voiceRules, terms, maxWords }) => {
        const rules = buildContentRules(voiceRules, { terms, patterns: [] });
        const prompt = buildCopyPrompt(item, persona, rules, maxWords);
        const { system, user } = renderPrompt(prompt);
        const all = `${system}\n${user}`;
        const selected = item.styleRuleIndexes.length ? item.styleRuleIndexes.map((i) => persona.styleRules[i]!) : persona.styleRules;
        ok(all.includes(persona.displayName) && all.includes(persona.tone), "persona card missing");
        for (const r of selected) ok(all.includes(r), () => `style rule missing: ${r}`);
        ok(all.includes(item.kind), "kind missing");
        for (const m of item.allowedMentions) ok(all.includes(m), () => `mention missing: ${m}`);
        if (item.allowedMentions.length === 0) ok(all.includes("Mention no song titles or artists."), "no-mentions sentence missing");
        ok(new RegExp(`\\b${maxWords}\\b`).test(all), "maxWords missing");
        // The minimum word count that fills DJ_SEGMENT_MIN_MS, capped at maxWords (Req 3.1, 7.6).
        const minWords = Math.min(MIN_WORDS_FOR_SEGMENT, maxWords);
        if (minWords < maxWords) ok(user.includes(`at least ${minWords} and at most ${maxWords} words`), "minimum word count missing");
        ok(all.includes(rules.voiceRules), "content rules missing");
        for (const t of terms) ok(all.includes(t), () => `banned term missing: ${t}`);
        ok(JSON.stringify(renderPrompt(structuredClone(prompt))) === JSON.stringify({ system, user }), "rendering is not deterministic");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
