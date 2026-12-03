// Feature: generated-music, Property 1: Every planned track gets a valid, unique brief
import fc from "fast-check";
import { describe, it } from "vitest";
import { testRules } from "@station/core/lib/dj/testing/arbitraries";
import { oracleHasTerm } from "@station/core/lib/dj/testing/oracles";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { committedContent } from "@station/core/test/dj-content";
import { planTracks } from "./brief";
import { EMPTY_CATALOG } from "./catalog";
import { BLOCK_BPM, BPM_MAX, BPM_MIN } from "./constants";
import { prepareBriefs } from "./generate";
import { ScriptedLlm, arbBriefReply, arbTitle } from "./testing/fakes";

const { personas } = committedContent();
const rules = testRules();
const signal = new AbortController().signal;

/** Independent oracle for a well-formed brief. */
function oracleValid(b: { title: string; mood: string; tempoBpm: number; instruments: string[] }): string | undefined {
  if (!/^\p{L}[\p{L} '’-]*$/u.test(b.title) || b.title.split(/\s+/).length > 6 || b.title.length > 48) return `title "${b.title}"`;
  if (/godwoken air/i.test(b.title)) return "station name in title";
  if (!b.mood || b.mood.length > 80 || /\d/.test(b.mood)) return `mood "${b.mood}"`;
  if (!Number.isInteger(b.tempoBpm) || b.tempoBpm < BPM_MIN || b.tempoBpm > BPM_MAX) return `tempo ${b.tempoBpm}`;
  if (b.instruments.length < 1 || b.instruments.length > 5 || b.instruments.some((i) => /\d|"/.test(i))) return "instruments";
  for (const t of rules.bannedTerms) for (const s of [b.title, b.mood, ...b.instruments]) if (oracleHasTerm(s, t)) return `banned "${t}"`;
  return undefined;
}

describe("prepareBriefs", () => {
  it("Property 1: one valid brief per slot, titles unique across the catalog, LLM briefs kept when valid", async () => {
    let fromLlm = 0;
    let fromTemplate = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.record({ evening: fc.nat(6), "late-night": fc.nat(6) }),
        fc.string({ maxLength: 6 }),
        fc.array(arbBriefReply, { minLength: 1, maxLength: 10 }),
        fc.boolean(),
        fc.uniqueArray(arbTitle, { maxLength: 4 }),
        async (counts, seed, replies, hasComplete, existingTitles) => {
          const slots = planTracks(counts, seed);
          const llm = new ScriptedLlm(replies);
          const provider = hasComplete ? llm : { name: "mock" as const, network: false, generate: llm.generate.bind(llm) };
          const licenses = {
            version: 1,
            assets: existingTitles.map((title, i) => ({ file: `public/audio/music/other-${i}.mp3`, kind: "music" as const, title, artist: "Someone", license: "CC0-1.0", sourceUrl: "https://example.org", dateAdded: "2026-12-01", allowed: true })),
          };
          const { briefs } = await prepareBriefs({ slots, personas, rules, licenses, catalog: EMPTY_CATALOG }, provider, signal);
          ok(briefs.length === slots.length, "one brief per slot");
          const seen = new Set(existingTitles.map((t) => t.toLowerCase()));
          briefs.forEach((b, i) => {
            ok(b.trackId === slots[i]!.trackId && b.blockId === slots[i]!.blockId, "brief order or block changed");
            const bad = oracleValid(b);
            ok(bad === undefined, () => `${b.trackId}: ${bad}`);
            ok(!seen.has(b.title.toLowerCase()), () => `${b.trackId}: duplicate title ${b.title}`);
            seen.add(b.title.toLowerCase());
            if (b.source === "template") fromTemplate++;
            else fromLlm++;
          });
          if (!hasComplete) ok(briefs.every((b) => b.source === "template") && llm.calls.length === 0, "no complete() must mean template briefs");
          // A valid reply that is not a duplicate is never thrown away.
          const first = replies[0]!;
          const inBlockTempo = (bpm: number) => {
            const [lo, hi] = BLOCK_BPM[slots[0]!.blockId];
            return bpm >= Math.max(BPM_MIN, lo - 10) && bpm <= Math.min(BPM_MAX, hi + 20);
          };
          if (hasComplete && briefs.length && first.kind === "valid" && oracleValid(first) === undefined && inBlockTempo(first.tempoBpm) && !existingTitles.some((t) => t.toLowerCase() === first.title.toLowerCase())) {
            ok(briefs[0]!.source === "ollama", "a valid first reply was replaced by a template");
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
    ok(fromLlm > 0 && fromTemplate > 0, "both brief sources must be exercised");
  });
});
