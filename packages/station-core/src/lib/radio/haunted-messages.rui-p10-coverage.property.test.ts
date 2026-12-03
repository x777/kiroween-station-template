// Feature: retro-radio-ui, Property 10: Message coverage
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readJson } from "../../test/dj-content";
import { LEGACY_NOTICES } from "../../test/legacy-station";
import { HAUNTED_MESSAGE_MAX } from "./constants";
import { HAUNTED_CODES, hauntedMessage, hauntedText } from "./notices";
import { NUM_RUNS } from "./testing/arbitraries";

const banned = (readJson("content/personas/banned-terms.json") as { terms: string[] }).terms;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bannedRes = banned.map((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(t)}($|[^\\p{L}\\p{N}])`, "iu"));

const FORBIDDEN = [/:\/\//, /www\./i, /\/audio\//, /public\//, /\.json/i, /\.wav/i, /\.mp3/i, /\b\d{3}\b/, /\bat \S*\(/, /Error:/];

describe("haunted messages", () => {
  it("Property 10: every code has a short, plain, clean message", () => {
    fc.assert(
      fc.property(fc.constantFrom(...HAUNTED_CODES), (c) => {
        const msg = hauntedMessage(c, LEGACY_NOTICES);
        expect(msg.code).toBe(c);
        expect(msg.opening.trim()).not.toBe("");
        expect(msg.plain.trim()).not.toBe("");
        expect(msg.plain.endsWith(".")).toBe(true);
        const text = hauntedText(c, LEGACY_NOTICES);
        expect(text.length).toBeLessThanOrEqual(HAUNTED_MESSAGE_MAX);
        for (const re of FORBIDDEN) expect(text, `${c} matches ${re}`).not.toMatch(re);
        for (const re of bannedRes) expect(text, `${c} has a banned term ${re}`).not.toMatch(re);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
