// station-template task 9.10 (Req 2.1, 9.4): the failure codes, their priority and the guide reducer stay in the core;
// the words come from skin.copy of the station config. Any station's notices and guide steps render as written, a code
// without words reads as `unknown`, and the legacy station keeps today's words.
import { describe, expect, it } from "vitest";
import { LEGACY_NOTICES, legacyStationConfig } from "../../test/legacy-station";
import { validateStationConfig } from "../config/validate";
import { GUIDE_ORDER, guideStepText } from "./guide";
import { HAUNTED_CODES, HAUNTED_MESSAGE_MAX, activeCondition, hauntedMessage, hauntedText } from "./notices";

const words = Object.fromEntries(HAUNTED_CODES.map((code) => [code, { opening: `Opening of ${code}.`, plain: `Plain words for ${code}.` }]));

describe("notices from skin.copy.notices", () => {
  it("render any station's words for every code", () => {
    for (const code of HAUNTED_CODES) {
      expect(hauntedMessage(code, words)).toEqual({ code, opening: `Opening of ${code}.`, plain: `Plain words for ${code}.` });
      expect(hauntedText(code, words)).toBe(`Opening of ${code}. Plain words for ${code}.`);
    }
  });

  it("read a code without words as unknown", () => {
    const partial = Object.fromEntries(Object.entries(words).filter(([code]) => code !== "dead-air"));
    expect(hauntedMessage("dead-air", partial)).toEqual({ code: "unknown", opening: "Opening of unknown.", plain: "Plain words for unknown." });
    expect(hauntedMessage("dead-air", {})).toEqual({ code: "unknown", opening: "", plain: "" });
  });

  it("give the legacy station today's words", () => {
    expect(hauntedText("empty-frequency", LEGACY_NOTICES)).toBe(
      "Only the wind lives on this frequency. Nothing broadcasts here. Turn the dial back, or press Back to Godwoken Air.",
    );
    expect(hauntedMessage("request-network", LEGACY_NOTICES).opening).toBe("Your slip blew away in the night wind.");
  });

  it("keep the priority of the shared notice in the core", () => {
    expect(activeCondition({ deadAir: true, clockDegraded: true, emptyFrequency: true })).toBe("dead-air");
    expect(activeCondition({ unknown: true, audioBlocked: true })).toBe("unknown");
    expect(activeCondition({})).toBeUndefined();
  });

  it("hold the length bound the validator checks for every station's notices", () => {
    expect(HAUNTED_MESSAGE_MAX).toBe(160);
    const config = legacyStationConfig();
    config.skin.copy.notices["dead-air"] = { opening: "Signal dropped, retrying.", plain: "x".repeat(HAUNTED_MESSAGE_MAX) };
    const result = validateStationConfig(config);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => e.path)).toEqual(["skin.copy.notices.dead-air"]);
  });
});

describe("the guide from skin.copy.guide", () => {
  it("reads each step's text in the core's order, whatever order the config lists them in", () => {
    const guide = { name: "Percy", steps: [{ id: "dial", text: "Turn the dial." }, { id: "tune-in", text: "Press Tune in." }, { id: "request", text: "Write a letter." }] };
    expect(GUIDE_ORDER.map((step) => guideStepText(guide, step))).toEqual(["Press Tune in.", "Turn the dial.", "Write a letter."]);
    expect(guideStepText({ name: "Tilde", steps: [] }, "dial")).toBe("");
  });

  it("gives the legacy station today's Wisp", () => {
    const { guide } = legacyStationConfig().skin.copy;
    expect(guide.name).toBe("Wisp");
    expect(guideStepText(guide, "tune-in")).toBe("Psst, I'm Wisp. Press Tune in and the station will find you. I promise it only haunts a little.");
  });
});
