import fc from "fast-check";
import { describe, it } from "vitest";
import { readJson } from "@station/core/test/dj-content";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { loadModerationRules, moderate } from "./moderation";
import { arbDedicationText, arbName } from "./testing/arbitraries";
import { oracleHasEmail, oracleHasMarkup, oracleHasPhone, oracleHasTerm, oracleHasUrl } from "./testing/oracles";

const moderationJson = readJson("content/requests/moderation.json") as { terms: string[]; patterns: string[] };
const bannedJson = readJson("content/personas/banned-terms.json") as { terms: string[]; patterns: string[] };
const rules = loadModerationRules(moderationJson, bannedJson);
const terms = [...moderationJson.terms, ...bannedJson.terms];
const patterns = [...moderationJson.patterns, ...bannedJson.patterns].map((p) => new RegExp(p, "i"));

function unsafe(text: string): string | null {
  if (oracleHasUrl(text)) return "url";
  if (oracleHasEmail(text)) return "email";
  if (oracleHasPhone(text)) return "phone";
  if (oracleHasMarkup(text)) return "markup";
  const term = terms.find((t) => oracleHasTerm(text, t));
  if (term) return `term ${term}`;
  const pat = patterns.find((p) => p.test(text));
  return pat ? `pattern ${pat.source}` : null;
}

describe("Moderator", () => {
  // Feature: listener-requests, Property 8: Moderator output safety
  it("Property 8: accepted names and dedications hold no rule entry, URL, email, phone number or markup", () => {
    let accepted = 0;
    fc.assert(
      fc.property(arbName, arbDedicationText, (name, dedication) => {
        const r = moderate(name, dedication, rules);
        if (!r.ok) return;
        accepted++;
        for (const [field, text] of [["name", r.name], ["dedication", r.dedication]] as const) {
          const why = unsafe(text);
          ok(why === null, () => `${field} ${JSON.stringify(text)} accepted but has ${why}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
    ok(accepted > 0, "generator never produced an accepted request");
  });
});
