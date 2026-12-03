import { describe, expect, it } from "vitest";
import { formatProblems, quotedPhrases, termMatcher } from "../../dj/copy-validator";
import { MIN_WORDS_FOR_SEGMENT } from "../../dj/constants";
import { countWords } from "../../dj/words";
import { committedContent } from "../../../test/dj-content";
import { PHRASE_BANK, mockCopy } from "./mock";

const { rules } = committedContent();
const all = Object.values(PHRASE_BANK).flat();

describe("Mock_LlmProvider phrase bank (Req 2.6)", () => {
  it("has no quote characters, URLs, markup, digits or Banned_Terms", () => {
    for (const s of all) {
      expect(quotedPhrases(s), s).toEqual({ phrases: [], unbalanced: false });
      expect(formatProblems(s), s).toEqual([]);
      expect(/\d/.test(s), s).toBe(false);
      for (const t of rules.bannedTerms) expect(termMatcher(t).test(s), `${s} / ${t}`).toBe(false);
      for (const p of rules.bannedPatterns) expect(p.test(s), `${s} / ${p}`).toBe(false);
    }
  });

  it("returns the shortest fitting text below the minimum word count", () => {
    const prompt = { persona: { personaId: "p", displayName: "P", tone: "t", styleRules: ["r"] }, kind: "intro" as const, allowedMentions: [], maxWords: 5, contentRules: "" };
    expect(countWords(mockCopy(prompt))).toBeLessThanOrEqual(5);
    expect(countWords(mockCopy({ ...prompt, maxWords: 1 }))).toBe(1);
  });

  it("reaches the minimum word count when allowed", () => {
    const prompt = { persona: { personaId: "p", displayName: "P", tone: "t", styleRules: ["r"] }, kind: "request-read" as const, allowedMentions: [], maxWords: 112, contentRules: "" };
    expect(countWords(mockCopy(prompt))).toBeGreaterThanOrEqual(MIN_WORDS_FOR_SEGMENT);
  });
});
