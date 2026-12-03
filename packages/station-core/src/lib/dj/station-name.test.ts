// station-template task 9.6 (Req 2.1, 2.3, 3.3, 7.4): the core holds no station name or seed. The name comes from
// identity.name through the Content_Rules: the copy prompt names it, the Copy_Validator lets copy quote it and the mock
// LLM reads it from the prompt. The base schedule seed comes from `seed` of the config.
import { describe, expect, it } from "vitest";
import { buildSchedule } from "../scheduler/build-schedule";
import * as schedulerConstants from "../scheduler/constants";
import { createStation } from "../config/create-station";
import { mockCopy } from "../providers/llm/mock";
import { rootStationConfig, rootStationContent } from "../../test/station-config";
import { buildContentRules } from "./content-rules";
import * as djConstants from "./constants";
import { buildCopyPrompt, renderPrompt } from "./copy-prompt";
import { validateCopy } from "./copy-validator";
import { personaJson } from "./testing/arbitraries";
import type { CopyPrompt, SegmentPlanItem } from "./types";

const BANNED = { terms: ["sponsored by"], patterns: [] };
const persona = personaJson({ personaId: "evening-host", blockId: "evening", maxWords: 60, lineWords: { intro: [24], "back-announce": [24], "station-ident": [24] } }, ["lantern", "quiet"]);
const item: SegmentPlanItem = { segmentId: "evening-host-intro-01", personaId: "evening-host", blockId: "evening", kind: "intro", index: 1, allowedMentions: ["Amber Harbor"], fallbackIndex: 0, styleRuleIndexes: [] };
const promptFor = (stationName?: string): CopyPrompt => buildCopyPrompt(item, persona, buildContentRules("Be kind.", BANNED, stationName), 60);
const quoting = (name: string) => `Welcome back to "${name}" on the dial, where the lamp stays warm and the next song is waiting for you right now.`;

describe("the core holds no station name or seed", () => {
  it("dj/constants and scheduler/constants export neither", () => {
    expect(Object.keys(djConstants)).not.toContain("STATION_NAME");
    expect(Object.keys(schedulerConstants)).not.toContain("STATION_SEED");
  });
});

describe("the station name rides with the Content_Rules", () => {
  it("buildContentRules keeps a given name and leaves it out otherwise", () => {
    expect(buildContentRules("x", BANNED, "Kiro Community Radio").stationName).toBe("Kiro Community Radio");
    expect(buildContentRules("x", BANNED)).not.toHaveProperty("stationName");
    expect(buildContentRules("x", BANNED, "  ")).not.toHaveProperty("stationName");
  });

  it("the copy prompt names the station of the rules", () => {
    expect(promptFor("Godwoken Air").stationName).toBe("Godwoken Air");
    expect(renderPrompt(promptFor("Godwoken Air")).system.split("\n")[0]).toBe(`You are ${persona.displayName}, a fictional radio host on Godwoken Air.`);
    expect(renderPrompt(promptFor("Kiro Community Radio")).system.split("\n")[0]).toBe(`You are ${persona.displayName}, a fictional radio host on Kiro Community Radio.`);
    expect(promptFor()).not.toHaveProperty("stationName");
    expect(renderPrompt(promptFor()).system.split("\n")[0]).toBe(`You are ${persona.displayName}, a fictional radio host.`);
  });

  it("the Copy_Validator accepts only the station's own name as a quoted phrase besides the mentions", () => {
    const rules = buildContentRules("Be kind.", BANNED, "Kiro Community Radio");
    expect(validateCopy(quoting("Kiro Community Radio"), promptFor("Kiro Community Radio"), rules)).toMatchObject({ ok: true });
    const other = validateCopy(quoting("Godwoken Air"), promptFor("Kiro Community Radio"), rules);
    expect(other.ok).toBe(false);
    expect(!other.ok && other.violations).toContainEqual({ code: "unknown-mention", detail: "Godwoken Air" });
    const nameless = validateCopy(quoting("Godwoken Air"), promptFor(), buildContentRules("Be kind.", BANNED));
    expect(!nameless.ok && nameless.violations).toContainEqual({ code: "unknown-mention", detail: "Godwoken Air" });
  });

  it("the mock LLM opens with the station the prompt names, and its copy still validates", () => {
    for (const name of ["Godwoken Air", "Kiro Community Radio"]) {
      const prompt = promptFor(name);
      const copy = mockCopy(prompt);
      expect(copy.startsWith(`This is ${name}.`)).toBe(true);
      expect(validateCopy(copy, prompt, buildContentRules("Be kind.", BANNED, name)).ok).toBe(true);
    }
    expect(mockCopy(promptFor()).startsWith("This is the station.")).toBe(true);
    expect(mockCopy({ ...promptFor("Godwoken Air"), maxWords: 5 })).toBe("This is Godwoken Air.");
  });
});

describe("the base schedule seed comes from the config", () => {
  it("createStation hands config.seed to the schedule, and another seed gives another day", () => {
    const config = rootStationConfig();
    const station = createStation({ config, content: rootStationContent() });
    expect(station.program.base.seed).toBe("godwoken-air");
    const reseeded = createStation({ config: { ...config, seed: "another-station" }, content: rootStationContent() });
    expect(reseeded.program.base.seed).toBe("another-station");
    const day = (s: typeof station) => buildSchedule({ ...s.program.base, scheduleDate: "2026-11-26" }).schedule;
    expect(day(reseeded).items.map((i) => i.assetFile)).not.toEqual(day(station).items.map((i) => i.assetFile));
  });
});
