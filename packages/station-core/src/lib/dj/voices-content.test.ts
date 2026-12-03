import { describe, expect, it } from "vitest";
import { personaFileJson, readJson } from "../../test/dj-content";
import { parseVoiceRegistry } from "./voices";

describe("committed Voice_Registry (Req 6.6)", () => {
  it("lists only synthetic voices with a license name and URL", () => {
    const r = parseVoiceRegistry(readJson("content/personas/voices.json"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.voices.length).toBeGreaterThan(0);
    for (const v of r.value.voices) {
      expect(v.synthetic).toBe(true);
      expect(v.licenseName.trim()).not.toBe("");
      expect(v.licenseUrl).toMatch(/^https:\/\//);
      if (!v.publicUseAllowed) expect(v.notes ?? "").not.toBe("");
    }
  });

  it("has a registry entry for every persona voice", () => {
    const r = parseVoiceRegistry(readJson("content/personas/voices.json"));
    if (!r.ok) throw new Error("registry invalid");
    for (const f of ["content/personas/evening-host.json", "content/personas/late-night-host.json"]) {
      const voices = (personaFileJson(f) as { voices: Record<string, string> }).voices;
      for (const [provider, id] of Object.entries(voices)) {
        expect(r.value.voices.some((v) => v.provider === provider && v.voiceId === id), `${f} ${provider}:${id}`).toBe(true);
      }
    }
  });
});
