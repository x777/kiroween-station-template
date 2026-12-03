// station-template task 7.8 (Req 4.2): the Config_Validator's plain-English messages, each starting with the
// Field_Path, as in the design's examples; and the catalogue of single-field breaks the properties draw from.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseLocalUrl } from "../providers/music/comfyui";
import { rootStationConfig } from "../../test/station-config";
import { stationValidate } from "./index";
import type { StationConfig } from "./schema";
import { CONFIG_BREAKS } from "./testing/arbitraries";
import { fieldPath, isLoopbackUrl, validateStationConfig } from "./validate";

/** The messages of validating a copy of the root config after `change`; [] when it is valid. */
function messagesAfter(change: (config: StationConfig) => void): string[] {
  const config = rootStationConfig();
  change(config);
  const result = validateStationConfig(config);
  return result.ok ? [] : result.errors.map((e) => e.message);
}

describe("validateStationConfig on the root station", () => {
  it("accepts the root config and returns the same object, typed", () => {
    const config = rootStationConfig();
    const result = validateStationConfig(config);
    expect(result.ok ? [] : result.errors.map((e) => e.message)).toEqual([]);
    expect(result.ok && result.config).toBe(config);
  });

  it("stationValidate gives the verdict as printable lines", () => {
    expect(stationValidate(rootStationConfig())).toEqual({ ok: true, problems: [] });
    const broken = rootStationConfig();
    broken.dial.station = 2000;
    expect(stationValidate(broken)).toEqual({ ok: false, problems: ["dial.station: 2000 is outside the band [875, 1080]."] });
  });
});

describe("the design's example messages", () => {
  it("a station outside the band", () => {
    expect(messagesAfter((c) => (c.dial.station = 2000))).toContain("dial.station: 2000 is outside the band [875, 1080].");
  });

  it("a step that cannot reach the station", () => {
    expect(messagesAfter((c) => (c.dial.step = 4))).toContain(
      "dial.step: station 966 is not reachable from min 875 by step 4 (966 − 875 = 91 is not divisible by 4).",
    );
  });

  it('a start of "24:00"', () => {
    expect(messagesAfter((c) => (c.blocks[1]!.start = "24:00"))).toEqual(['blocks[1].start: "24:00" is not a valid HH:MM UTC time.']);
  });

  it("a duplicate start", () => {
    const messages = messagesAfter((c) => {
      c.blocks.push({ ...structuredClone(c.blocks[0]!), id: "matinee", start: "23:00" });
    });
    expect(messages).toEqual(['blocks[2].start: "23:00" duplicates blocks[1].start; each block needs a unique start.']);
  });

  it("an unknown personaId", () => {
    const messages = messagesAfter((c) => (c.personas = c.personas.filter((p) => p.id !== "evening-host")));
    expect(messages).toEqual(['blocks[0].personaId: "evening-host" is not defined in personas.']);
  });

  it("a colour pair below the contrast minimum", () => {
    expect(messagesAfter((c) => (c.skin.themes.evening!.text = "#5a4636"))).toEqual([
      "skin.themes.evening: text #5a4636 on background #1b120c has contrast 2.0:1, below the 4.5:1 minimum.",
      "skin.themes.evening: text #5a4636 on surface #2c1d12 has contrast 1.8:1, below the 4.5:1 minimum.",
    ]);
  });
});

describe("other checks", () => {
  it("reports a config that is not an object, and unknown fields at any depth", () => {
    expect(validateStationConfig(null)).toEqual({
      ok: false,
      errors: [{ path: "config", message: "config: must be an object, the argument of defineStation; got null." }],
    });
    const messages = messagesAfter((c) => {
      Object.assign(c, { colour: "red" });
      Object.assign(c.blocks[0]!, { handoffIn: true });
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatch(/^colour: is not a field of a Station_Config; use identity, dial, seed, /);
    expect(messages[1]).toMatch(/^blocks\[0\]\.handoffIn: is not a field of a block; use id, name, /);
  });

  it("reports every missing section by its own Field_Path", () => {
    const result = validateStationConfig({});
    const paths = result.ok ? [] : result.errors.map((e) => e.path);
    expect(paths).toEqual(["seed", "contentDir", "site", "identity", "dial", "blocks", "personas", "skin", "segmentTypes", "requests", "music"]);
  });

  it("a duplicate block id", () => {
    expect(messagesAfter((c) => (c.blocks[1]!.id = "evening"))).toContain('blocks[1].id: "evening" duplicates blocks[0].id; each block needs a unique id.');
  });

  it("checks the theme and segment references, the music and the guide steps", () => {
    expect(
      messagesAfter((c) => {
        c.identity.theme = "dusk";
        c.blocks[0]!.segmentKinds.push("tip");
        c.segmentTypes.push({ kind: "history-note", source: "lines", placement: { blocks: ["matinee"] } });
        c.music.creditText = "Machine-generated music.";
        c.music.briefs.evening!.bpm = [100, 70];
        c.skin.copy.guide.steps.pop();
      }),
    ).toEqual([
      'identity.theme: "dusk" is not a theme in skin.themes.',
      'segmentTypes[5].linesFile: is required for a "lines" kind; name the lines file it reads, such as "dj/lines/history-notes.json".',
      'segmentTypes[5].placement.blocks[0]: "matinee" is not a block in the grid.',
      'blocks[0].segmentKinds[4]: "tip" is not declared in segmentTypes.',
      "music.creditText: must contain {model}, where the credit line names the music model.",
      "music.briefs.evening.bpm: [100, 70] is not a tempo range; the low tempo must not exceed the high one.",
      'skin.copy.guide.steps: needs a "request" step.',
    ]);
  });

  it("names a missing notice code and an over-long notice", () => {
    const opening = rootStationConfig().skin.copy.notices["unknown"]!.opening;
    const messages = messagesAfter((c) => {
      delete c.skin.copy.notices["dead-air"];
      c.skin.copy.notices["unknown"]!.plain = "x".repeat(200);
    });
    expect(messages).toEqual([
      "skin.copy.notices.dead-air: is required.",
      `skin.copy.notices.unknown: is ${opening.length + 1 + 200} characters with its opening; keep opening and plain to 160 together.`,
    ]);
  });

  it("writes Field_Paths with dots for plain keys and brackets for indexes and other keys", () => {
    expect(fieldPath("", "dial")).toBe("dial");
    expect(fieldPath("blocks", 2)).toBe("blocks[2]");
    expect(fieldPath("skin.themes", "late-night")).toBe("skin.themes.late-night");
    expect(fieldPath("music.briefs", "late night")).toBe('music.briefs["late night"]');
  });

  it("isLoopbackUrl follows the ComfyUI provider's own loopback rule", () => {
    const urls = [
      "http://127.0.0.1:8188", "http://localhost:8188", "127.0.0.1:8188", "http://[::1]:8188", "https://127.5.0.1",
      "http://192.168.1.20:8188", "http://example.com", "http://128.0.0.1", "http://user:pw@127.0.0.1:8188",
      "ftp://127.0.0.1", "http://127.0.0.256", "not a url",
    ];
    for (const url of urls) expect(isLoopbackUrl(url), url).toBe(parseLocalUrl(url).ok);
  });
});

describe("the catalogue of single-field breaks (task 7.5)", () => {
  for (const b of CONFIG_BREAKS) {
    it(`${b.name}: the validator names the broken field`, () => {
      const base = rootStationConfig();
      expect(b.applies(base)).toBe(true);
      for (const { config, path } of fc.sample(b.break(base), { numRuns: 5, seed: 7 })) {
        const result = validateStationConfig(config);
        expect(result.ok ? [] : result.errors.map((e) => e.path)).toContain(path);
      }
    });
  }
});
