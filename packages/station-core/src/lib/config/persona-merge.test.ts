// station-template task 9.4 (Req 3.5, 7.1): a persona's prose lines stay in its lines file and the rest of the persona
// lives in personas[] of the station config. The merge builds the persona JSON parsePersona has always validated, so
// the DJ core and the persona tests see the same Persona as before the split.
import { describe, expect, it } from "vitest";
import { PERSONA_FILES, committedContent, personaFileJson, readJson } from "../../test/dj-content";
import { LEGACY_STATION_CONFIG, legacyStationConfig } from "../../test/legacy-station";
import { parsePersona } from "../dj/persona";
import { personaJson } from "./persona-merge";
import type { PersonaConfig } from "./schema";

const evening = (): PersonaConfig => legacyStationConfig().personas[0]!;
const lines = () => readJson("content/personas/evening-host.json");

describe("the committed persona files after the split", () => {
  it("hold only the fallback lines and the request-read templates", () => {
    for (const file of PERSONA_FILES) expect(Object.keys(readJson(file) as object), file).toEqual(["fallbackLines", "requestRead"]);
  });

  it("name every persona of the config, which holds the rest of each persona", () => {
    expect(PERSONA_FILES).toEqual(["content/personas/evening-host.json", "content/personas/late-night-host.json"]);
    expect(LEGACY_STATION_CONFIG.personas.map((p) => [p.id, p.displayName, p.promptStyle.maxWords, p.voice])).toEqual([
      ["evening-host", "Mara Vell", 70, { piper: "en_US-ljspeech-high", cloudflare: "en" }],
      ["late-night-host", "The Night Clerk", 60, { piper: "en_US-ljspeech-high", cloudflare: "en" }],
    ]);
  });
});

describe("personaJson", () => {
  it("builds the persona file of before the split, key for key", () => {
    const json = personaJson(evening(), lines(), "evening");
    expect(Object.keys(json)).toEqual(["personaId", "blockId", "displayName", "tone", "styleRules", "maxWords", "fallbackLines", "requestRead", "voices"]);
    expect(json).toMatchObject({
      personaId: "evening-host",
      blockId: "evening",
      displayName: "Mara Vell",
      tone: "Warm, brief and upbeat, like a friend keeping the lamp on for you. Never sarcastic about listeners or their requests.",
      maxWords: 70,
      voices: { piper: "en_US-ljspeech-high", cloudflare: "en" },
    });
    expect(json.styleRules).toEqual(evening().promptStyle.styleRules);
    expect(json.fallbackLines).toEqual((lines() as { fallbackLines: unknown }).fallbackLines);
    expect(json.requestRead).toEqual((lines() as { requestRead: unknown }).requestRead);
  });

  it("gives parsePersona a persona it accepts, for every TTS provider the voices name", () => {
    for (const file of PERSONA_FILES) {
      const r = parsePersona(file, personaFileJson(file), ["piper", "cloudflare"]);
      expect(r.ok, file).toBe(true);
    }
    expect(committedContent().personas.map((p) => p.personaId)).toEqual(["evening-host", "late-night-host"]);
  });

  it("takes only the lines from a lines file, so a leftover persona field never overrides the config", () => {
    const old = { ...(lines() as object), personaId: "someone-else", displayName: "Old Name", tone: "Old tone.", maxWords: 20, voices: { piper: "old" } };
    const json = personaJson(evening(), old, "evening");
    expect(json).toMatchObject({ personaId: "evening-host", displayName: "Mara Vell", maxWords: 70, voices: { piper: "en_US-ljspeech-high", cloudflare: "en" } });
  });

  it("copies the config's lists, so parsing and changing the merge leaves the config alone", () => {
    const persona = evening();
    const json = personaJson(persona, lines(), "evening") as { styleRules: string[] };
    json.styleRules.push("Shout.");
    expect(persona.promptStyle.styleRules).toHaveLength(5);
  });

  it("carries only the TTS voices, never the speechSynthesis hints", () => {
    const persona = { ...evening(), voice: { piper: "p", speechSynthesis: { rate: 0.9, pitch: 1.1 } } };
    expect(personaJson(persona, lines(), "evening").voices).toEqual({ piper: "p" });
  });

  it("lets parsePersona name a missing lines field on the lines file", () => {
    const r = parsePersona("content/personas/evening-host.json", personaJson(evening(), { fallbackLines: (lines() as { fallbackLines: unknown }).fallbackLines }, "evening"), []);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.message)).toContain("content/personas/evening-host.json requestRead: is required");
  });
});
