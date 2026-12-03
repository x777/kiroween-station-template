// station-template task 9.9 (Req 2.1, 2.5, 3.7): the music pipeline reads each block's style, tempo range and word
// bank from music.briefs of the station config, every track's artist from music.houseBand and the credit sentence from
// music.creditText; only the track counts keep a core default. Any block id of any station works, and a block without
// a brief is a plain error instead of a silent fallback to another block's music.
import { describe, expect, it } from "vitest";
import type { MusicBriefConfig } from "../config/schema";
import { buildContentRules } from "../dj/content-rules";
import { briefOf, briefRequest, briefViolations, planTracks, slotHints, templateBrief, trackIdFor, type MusicBriefs } from "./brief";
import { musicCaption } from "./caption";
import { parseMusicCatalog } from "./catalog";
import { DEFAULT_TRACK_COUNTS, trackCountFor } from "./constants";
import { generatedMusicCredit } from "./credits";
import { renderTracks } from "./generate";
import { ScriptedMusic } from "./testing/fakes";
import type { TrackSlot } from "./types";

const hymnal: MusicBriefConfig = {
  style: "public-domain hymn tunes on church organ",
  bpm: [56, 76],
  moods: ["reverent"],
  instruments: [["pipe organ", "chimes"]],
  titleWords: { adjectives: ["Quiet"], nouns: ["Chapel"], patterns: ["{A} {N}"] },
  fallbackSuffix: "Hymn",
  count: 4,
};
const briefs: MusicBriefs = { "morning-hymnal": hymnal };
const rules = buildContentRules("Be kind.", { terms: [], patterns: [] }, "Test Station");
const ctx = (usedTitles = new Set<string>()) => ({ rules, reservedNames: [], usedTitles, briefs });
const slot: TrackSlot = { trackId: trackIdFor("morning-hymnal", 1), blockId: "morning-hymnal", index: 1, seed: 7 };

describe("music briefs from the station config", () => {
  it("keep only the track counts as a core default", () => {
    expect([trackCountFor("evening"), trackCountFor("late-night")]).toEqual([DEFAULT_TRACK_COUNTS.evening, DEFAULT_TRACK_COUNTS["late-night"]]);
    expect([trackCountFor("evening"), trackCountFor("late-night"), trackCountFor("morning-hymnal")]).toEqual([8, 6, 8]);
  });

  it("plan tracks for the blocks the counts name, in their order", () => {
    expect(planTracks({ "morning-hymnal": 2, "the-vigil": 1 }, "s").map((s) => [s.trackId, s.blockId])).toEqual([
      ["gen-morning-hymnal-01", "morning-hymnal"],
      ["gen-morning-hymnal-02", "morning-hymnal"],
      ["gen-the-vigil-01", "the-vigil"],
    ]);
  });

  it("give any block its brief's style, tempo range and word bank", () => {
    const { system, user } = briefRequest(slot, undefined, ctx());
    expect(system).toContain("You name and describe instrumental tracks for Test Station, a fictional radio station.");
    expect(system).toContain(`Style: ${hymnal.style}.`);
    expect(user).toContain("- tempoBpm: an integer from 56 to 76.");
    const hint = slotHints(slot, hymnal);
    expect(hint.theme).toBe("quiet chapel");
    expect(["pipe organ", "chimes"]).toContain(hint.lead);
    const brief = templateBrief(slot, ctx());
    expect(brief).toMatchObject({ title: "Quiet Chapel", mood: "reverent", instruments: ["pipe organ", "chimes"], source: "template" });
    expect(brief.tempoBpm).toBeGreaterThanOrEqual(56);
    expect(brief.tempoBpm).toBeLessThanOrEqual(76);
    expect(musicCaption(brief, hymnal.style).split("\n")[0]).toBe(`Global Metadata: Public-domain hymn tunes on church organ. ${brief.tempoBpm} BPM. Mood: reverent.`);
    // The brief's range, widened by 10 below and 20 above, bounds an LLM's tempo.
    const candidate = { title: "Quiet Chapel", mood: "reverent", instruments: ["pipe organ"] };
    expect(briefViolations({ ...candidate, tempoBpm: 96 }, "morning-hymnal", ctx())).toEqual([]);
    expect(briefViolations({ ...candidate, tempoBpm: 97 }, "morning-hymnal", ctx())).toEqual(["bad-tempo"]);
    expect(briefViolations({ ...candidate, tempoBpm: 45 }, "morning-hymnal", ctx())).toEqual(["bad-tempo"]);
  });

  it("end the template walk on the brief's own fallback title", () => {
    const used = new Set(["", " again", " revisited", " reprise", " once more"].map((suffix) => `quiet chapel${suffix}`));
    expect(templateBrief(slot, ctx(used)).title).toBe("Quiet Chapel Hymn");
  });

  it("make a block without a brief a plain error", () => {
    expect(() => briefOf(briefs, "the-vigil")).toThrow('no music brief for block "the-vigil"; add music.briefs["the-vigil"] to the station config');
    expect(() => briefOf(briefs, "toString")).toThrow(/no music brief for block "toString"/);
    expect(() => templateBrief({ ...slot, blockId: "the-vigil" }, ctx())).toThrow(/no music brief/);
  });

  it("credit every track to the house band, name the station in its licence row and check every brief before rendering", async () => {
    const music = new ScriptedMusic([{ kind: "wav", ms: 30_000 }]);
    const input = {
      slots: [slot],
      briefs: [templateBrief(slot, ctx())],
      durationSec: 30,
      licenses: { version: 1, assets: [] },
      playlist: { entries: [] },
      catalog: { version: 1 as const, tracks: [] },
      today: "2026-12-03",
      seed: "s",
      replacePlaceholders: false,
      musicBriefs: briefs,
      houseBand: "Test Station House Band",
    };
    const ports = { music, llmName: "mock" as const, log: () => {} };
    const signal = new AbortController().signal;
    const named = await renderTracks({ ...input, stationName: "Test Station" }, ports, signal);
    expect(named.produced[0]).toMatchObject({ artist: "Test Station House Band", blockId: "morning-hymnal" });
    expect(music.calls[0]!.caption.split("\n")[0]).toMatch(/^Global Metadata: Public-domain hymn tunes on church organ\./);
    expect(named.licenses.assets[0]!.notes).toMatch(/Machine-generated; dedicated CC0 by Test Station\.$/);
    const unnamed = await renderTracks(input, ports, signal);
    expect(unnamed.licenses.assets[0]!.notes).toMatch(/dedicated CC0 by the station\.$/);
    const calls = music.calls.length;
    await expect(renderTracks({ ...input, slots: [{ ...slot, blockId: "the-vigil" }] }, ports, signal)).rejects.toThrow(/no music brief/);
    expect(music.calls.length).toBe(calls);
  });

  it("render the station's credit sentence, with the model names in place of {model}", () => {
    const row = (generator: string) => ({ file: "public/audio/music/gen-morning-hymnal-01.mp3", kind: "music" as const, title: "t", artist: "a", license: "CC0-1.0", sourceUrl: "u", dateAdded: "d", allowed: true, generator });
    const text = "Some music on Test Station is machine-generated by the station{model}.";
    expect(generatedMusicCredit({ version: 1, assets: [row("comfyui:minimax-music3")] }, text)).toBe("Some music on Test Station is machine-generated by the station with MiniMax-Music3.");
    expect(generatedMusicCredit({ version: 1, assets: [row("mock:chords")] }, text)).toBe("Some music on Test Station is machine-generated by the station.");
    expect(generatedMusicCredit({ version: 1, assets: [] }, text)).toBeUndefined();
  });

  it("read a catalog of the grid's blocks, and name the blocks in the error otherwise", () => {
    const track = { trackId: "gen-morning-hymnal-01", blockId: "morning-hymnal", title: "Quiet Chapel", mood: "reverent", tempoBpm: 60, instruments: ["pipe organ"], source: "template", file: "public/audio/music/gen-morning-hymnal-01.wav", artist: "Band", durationMs: 30_000, seed: 1, generator: "mock:chords", caption: "c" };
    expect(parseMusicCatalog({ tracks: [track] }, ["morning-hymnal", "the-vigil", "noon"]).tracks[0]!.blockId).toBe("morning-hymnal");
    expect(() => parseMusicCatalog({ tracks: [track] })).toThrow("content/music/tracks.json: tracks[0].blockId must be evening or late-night");
    expect(() => parseMusicCatalog({ tracks: [{ ...track, blockId: "dusk" }] }, ["morning-hymnal", "the-vigil", "noon"])).toThrow(
      "content/music/tracks.json: tracks[0].blockId must be one of morning-hymnal, the-vigil, noon",
    );
  });
});
