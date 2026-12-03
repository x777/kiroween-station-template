// Feature: generated-music, Property 2: The music model is only ever asked for instrumentals
import fc from "fast-check";
import { describe, it } from "vitest";
import { testRules } from "../dj/testing/arbitraries";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { planTracks } from "./brief";
import { instrumentalLyrics } from "./caption";
import { musicCaption, templateBrief } from "../../test/legacy-music";

describe("caption and lyrics", () => {
  it("Property 2: the caption says no vocals and carries the brief; lyrics are section tags only", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 6 }), fc.nat(5), fc.integer({ min: 0, max: 400 }), (seed, n, seconds) => {
        const slots = planTracks({ evening: n, "late-night": n }, seed);
        const ctx = { rules: testRules(), reservedNames: [], usedTitles: new Set<string>() };
        for (const slot of slots) {
          const b = templateBrief(slot, ctx);
          const c = musicCaption(b);
          ok(/no vocals, no singing, no spoken words/i.test(c), "caption must forbid vocals");
          ok(c.includes(`${b.tempoBpm} BPM`) && c.includes(b.mood), "caption lacks tempo or mood");
          for (const i of b.instruments) ok(c.includes(i), () => `caption lacks ${i}`);
          ok(!c.includes(b.title), "the title is not sent to the music model");
        }
        const lines = instrumentalLyrics(seconds).split("\n");
        ok(lines.length >= 3 && lines.length <= 12, "3 to 12 sections");
        ok(lines[0] === "[Intro]" && lines[lines.length - 1] === "[Outro]", "intro and outro");
        for (const l of lines) ok(/^\[[A-Za-z]+\]$/.test(l), () => `"${l}" is not a bare section tag`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
