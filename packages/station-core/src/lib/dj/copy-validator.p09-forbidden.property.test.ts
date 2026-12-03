// Feature: ai-dj-tts, Property 9: Injected forbidden content is always rejected
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { STATION_NAME } from "../../test/legacy-station";
import { validateCopy } from "./copy-validator";
import { mockCopy } from "../providers/llm/mock";
import { TEST_BANNED, arbCatalogString, arbCopyPrompt, arbWords, testRules } from "./testing/arbitraries";

const rules = testRules();

const arbCaseCase = fc.mixedCase(fc.constantFrom(...TEST_BANNED.terms));
const arbFormat = fc.oneof(
  fc.tuple(fc.constantFrom("http", "https", "ftp"), arbWords(1, 1)).map(([s, [w]]) => `${s}://${w}.org/${w}`),
  arbWords(1, 1).map(([w]) => `www.${w}.com`),
  arbWords(1, 1).map(([w]) => `${w}.radio`),
  arbWords(2, 2).map(([a, b]) => `${a}@${b}.net`),
  arbWords(1, 1).map(([w]) => `<${w}>`),
  arbWords(1, 1).map(([w]) => `</${w}>`),
  arbWords(2, 2).map(([a, b]) => `[${a}](${b})`),
  arbWords(1, 1).map(([w]) => `**${w}**`),
  arbWords(1, 1).map(([w]) => `\`${w}\``),
  arbWords(1, 1).map(([w]) => `# ${w}`),
);

/** Accepted copy: the mock's output for a prompt, which Property 4 shows is accepted. */
const arbAccepted = arbCopyPrompt.map((prompt) => {
  const r = validateCopy(mockCopy(prompt), prompt, rules);
  if (!r.ok) throw new Error("mock copy rejected; see Property 4");
  return { prompt, text: r.script.text };
});

function insertAt(text: string, at: number, piece: string): string {
  const words = text.split(" ");
  const i = at % (words.length + 1);
  return [...words.slice(0, i), piece, ...words.slice(i)].join(" ");
}

describe("Copy_Validator", () => {
  it("Property 9: injected unknown quotes, banned terms and formats are rejected", () => {
    fc.assert(
      fc.property(
        arbAccepted,
        fc.nat(),
        arbCatalogString.filter((s) => s !== STATION_NAME),
        arbCaseCase,
        arbFormat,
        ({ prompt, text }, at, phrase, term, format) => {
          const codes = (t: string) => {
            const r = validateCopy(t, { ...prompt, maxWords: 200 }, rules);
            return r.ok ? [] : r.violations;
          };
          if (!prompt.allowedMentions.includes(phrase)) {
            const v = codes(insertAt(text, at, `"${phrase}"`));
            ok(v.some((x) => x.code === "unknown-mention"), () => `quoted "${phrase}" not rejected`);
          }
          const vb = codes(insertAt(text, at, term));
          const entry = TEST_BANNED.terms.find((t) => t.toLowerCase() === term.toLowerCase());
          ok(vb.some((x) => x.code === "banned-term" && x.detail === entry), () => `banned ${term} not rejected: ${JSON.stringify(vb)}`);
          const vf = codes(insertAt(text, at, format));
          ok(vf.some((x) => x.code === "disallowed-format"), () => `format ${format} not rejected`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
