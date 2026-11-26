import { describe, expect, it } from "vitest";
import { committedContent, readJson } from "../../test/dj-content";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { extractMentions, validateScript } from "./copy-validator";
import { checkPersonas, parsePersona } from "./persona";
import { estimateDurationMs } from "./words";

describe("committed personas (Req 1.1, 4.9)", () => {
  const { personas, blockConfig, rules } = committedContent();

  it("provide evening-host and late-night-host for their blocks", () => {
    expect(personas.map((p) => [p.personaId, p.blockId])).toEqual([
      ["evening-host", "evening"],
      ["late-night-host", "late-night"],
    ]);
  });

  it("pass the Block_Config cross-check", () => {
    expect(checkPersonas(personas, blockConfig)).toEqual([]);
  });

  it("have fallback lines that validate and fit the segment bounds", () => {
    for (const p of personas) {
      for (const [kind, lines] of Object.entries(p.fallbackLines)) {
        for (const line of lines ?? []) {
          const r = validateScript(line, extractMentions(line, []), { allowedMentions: [], maxWords: p.maxWords }, rules);
          expect(r, `${p.personaId} ${kind}: ${line}`).toMatchObject({ ok: true });
          const ms = estimateDurationMs(line);
          expect(ms).toBeGreaterThanOrEqual(DJ_SEGMENT_MIN_MS);
          expect(ms).toBeLessThanOrEqual(DJ_SEGMENT_MAX_MS);
        }
      }
    }
  });

  it("have closing lines that pass the validator", () => {
    for (const p of personas) {
      const r = validateScript(p.requestRead.closingLine, [], { allowedMentions: [], maxWords: 112 }, rules);
      expect(r.ok).toBe(true);
    }
  });

  it("gives the late-night host a hand-off line", () => {
    expect(personas.find((p) => p.personaId === "late-night-host")?.fallbackLines["hand-off"]?.length).toBeGreaterThan(0);
  });
});

describe("parsePersona examples", () => {
  const raw = readJson("content/personas/evening-host.json") as Record<string, unknown>;

  it("reports a missing voice for a TTS provider in use", () => {
    const json = { ...raw, voices: {} };
    const r = parsePersona("x.json", json, ["piper"]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => [e.field, e.code])).toContainEqual(["voices.piper", "missing-voice"]);
  });

  it("reports a request template without its placeholders", () => {
    const json = structuredClone(raw) as { requestRead: { withoutDedication: string[] } };
    json.requestRead.withoutDedication = ["Here is a song for you, from all of us, on the request line tonight, friend."];
    const r = parsePersona("x.json", json, []);
    expect(!r.ok && r.errors.some((e) => e.code === "invalid-template")).toBe(true);
  });

  it("returns an error, never throws, for a non-object", () => {
    expect(parsePersona("x.json", null, [])).toMatchObject({ ok: false });
    expect(parsePersona("x.json", [1, 2], [])).toMatchObject({ ok: false });
  });
});
