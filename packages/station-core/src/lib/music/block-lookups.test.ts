// station-template task 8.5 (Req 2.5, 5.5): the block-keyed music tables keep their legacy keys behind string-keyed
// lookups. Evening and late-night read exactly today's values; any other block id of a grid reads the evening entry
// until task 9.9 takes these values from music.briefs.
import { describe, expect, it } from "vitest";
import { BLOCK_STYLE, blockStyleFor, briefRequest, templateBrief, trackIdFor } from "./brief";
import { musicCaption } from "./caption";
import { BLOCK_BPM, DEFAULT_TRACK_COUNTS, bpmRangeFor, legacyMusicBlock, trackCountFor } from "./constants";
import { buildContentRules } from "../dj/content-rules";
import type { TrackSlot } from "./types";

describe("music lookups by block id", () => {
  it("read today's evening and late-night values", () => {
    expect([trackCountFor("evening"), trackCountFor("late-night")]).toEqual([8, 6]);
    expect([trackCountFor("evening"), trackCountFor("late-night")]).toEqual([DEFAULT_TRACK_COUNTS.evening, DEFAULT_TRACK_COUNTS["late-night"]]);
    expect(bpmRangeFor("evening")).toEqual([70, 100]);
    expect(bpmRangeFor("late-night")).toEqual([52, 76]);
    expect(blockStyleFor("evening")).toBe(BLOCK_STYLE.evening);
    expect(blockStyleFor("late-night")).toBe(BLOCK_STYLE["late-night"]);
  });

  it("give any other block of a grid the evening entry", () => {
    for (const id of ["morning-hymnal", "deep-focus", "night", ""]) {
      expect(legacyMusicBlock(id)).toBe("evening");
      expect(trackCountFor(id)).toBe(DEFAULT_TRACK_COUNTS.evening);
      expect(bpmRangeFor(id)).toBe(BLOCK_BPM.evening);
      expect(blockStyleFor(id)).toBe(BLOCK_STYLE.evening);
    }
  });

  it("leave the brief prompt, the template brief and the caption of a legacy slot unchanged", () => {
    const slot: TrackSlot = { trackId: trackIdFor("late-night", 1), blockId: "late-night", index: 1, seed: 7 };
    const ctx = { rules: buildContentRules("Be kind.", { terms: [], patterns: [] }), reservedNames: [], usedTitles: new Set<string>() };
    const { system, user } = briefRequest(slot, undefined, ctx);
    expect(system).toContain(`Style: ${BLOCK_STYLE["late-night"]}.`);
    expect(user).toContain("- tempoBpm: an integer from 52 to 76.");
    const brief = templateBrief(slot, ctx);
    expect(brief.tempoBpm).toBeGreaterThanOrEqual(52);
    expect(brief.tempoBpm).toBeLessThanOrEqual(76);
    expect(musicCaption(brief).split("\n")[0]).toMatch(/^Global Metadata: Quiet instrumental ambient for a late-night radio show/);
  });
});
