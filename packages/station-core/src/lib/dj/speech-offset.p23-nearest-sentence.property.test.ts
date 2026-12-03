// Feature: ai-dj-tts, Property 23: Speech fallback starts at the nearest sentence
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { speechStartAt } from "./speech-offset";
import { arbWords, sentence } from "./testing/arbitraries";
import { oracleWordCount } from "./testing/oracles";

const arbText = fc
  .array(fc.tuple(arbWords(1, 12), fc.constantFrom(".", "!", "?")), { minLength: 1, maxLength: 8 })
  .map((ss) => ss.map(([w, p]) => sentence(w).slice(0, -1) + p).join(" "));

describe("speechStartAt", () => {
  it("Property 23: returns a sentence start with no strictly nearer sentence start", () => {
    fc.assert(
      fc.property(arbText, fc.integer({ min: 8_000, max: 45_000 }), fc.integer({ min: -1_000, max: 50_000 }), (text, slot, offset) => {
        // Oracle: sentence starts are 0 and every index after "<punct> ".
        const starts = [0];
        for (let i = 1; i < text.length; i++) if (text[i - 1] === " " && /[.!?]/.test(text[i - 2] ?? "")) starts.push(i);
        const perWord = slot / oracleWordCount(text);
        const at = (i: number) => oracleWordCount(text.slice(0, i)) * perWord;
        const got = speechStartAt(text, offset, slot);
        ok(starts.includes(got), () => `${got} is not a sentence start`);
        if (offset <= 0) ok(got === 0, "non-positive offset must start at 0");
        const d = Math.abs(at(got) - Math.max(offset, 0));
        for (const s of starts) ok(Math.abs(at(s) - Math.max(offset, 0)) >= d - 1e-9, () => `start ${s} is nearer than ${got}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
