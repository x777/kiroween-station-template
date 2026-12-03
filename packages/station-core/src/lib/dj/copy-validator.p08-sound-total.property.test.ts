// Feature: ai-dj-tts, Property 8: Validator soundness and totality
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { STATION_NAME } from "../../test/legacy-station";
import { validateCopy, validateScript, type ValidationResult } from "./copy-validator";
import { TEST_BANNED, arbCandidate, arbCatalogString, arbCopyPrompt, testRules } from "./testing/arbitraries";
import { oracleHasFormat, oracleHasTerm, oracleStraightQuoted, oracleWordCount } from "./testing/oracles";
import type { CopyPrompt } from "./types";

const rules = testRules();

function checkSound(r: ValidationResult, prompt: CopyPrompt) {
  if (!r.ok) {
    ok(r.violations.length > 0, "rejection without violations");
    return;
  }
  const { text, mentions } = r.script;
  const words = oracleWordCount(text);
  ok(words >= 1 && words <= prompt.maxWords, () => `accepted ${words} words (max ${prompt.maxWords})`);
  for (const m of mentions) {
    ok(prompt.allowedMentions.includes(m), () => `accepted unknown mention ${m}`);
    ok(text.includes(m), () => `accepted mention not in text ${m}`);
  }
  for (const q of oracleStraightQuoted(text)) {
    ok(prompt.allowedMentions.includes(q) || q === STATION_NAME, () => `accepted quoted phrase ${q}`);
  }
  for (const t of TEST_BANNED.terms) ok(!oracleHasTerm(text, t), () => `accepted banned term ${t}`);
  ok(!/forecast/i.test(text) && !/\d{1,2}:\d{2}/.test(text), "accepted banned pattern");
  ok(!oracleHasFormat(text), () => `accepted URL, email or markup: ${text}`);
}

const arbCase = arbCopyPrompt.chain((prompt) =>
  fc.record({
    prompt: fc.constant(prompt),
    candidate: arbCandidate(prompt.allowedMentions),
    mentions: fc.array(fc.oneof(fc.constantFrom(...prompt.allowedMentions, "x"), arbCatalogString), { maxLength: 4 }),
  }),
);

describe("Copy_Validator", () => {
  it("Property 8: validateCopy and validateScript are sound and total", () => {
    fc.assert(
      fc.property(arbCase, ({ prompt, candidate, mentions }) => {
        checkSound(validateCopy(candidate, prompt, rules), prompt);
        checkSound(validateScript(candidate, mentions, prompt, rules), prompt);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
