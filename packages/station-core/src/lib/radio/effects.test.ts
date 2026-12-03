// station-template task 9.12 (Req 9.1): each skin.effects flag that is on puts its class on the cabinet, in a fixed
// order; a flag that is off or left out adds nothing, and crackle (a sound) never adds a class.
import { describe, expect, it } from "vitest";
import { LEGACY_STATION_CONFIG } from "../../test/legacy-station";
import { EFFECT_CLASSES, effectClasses } from "./effects";

describe("effectClasses", () => {
  it("gives one class per visual effect that is on", () => {
    expect(effectClasses(LEGACY_STATION_CONFIG.skin.effects)).toEqual(["cabinet--tube-glow", "cabinet--grain"]);
    expect(effectClasses({ cursorBlink: true, crackle: false, tubeGlow: false, grain: false, scanlines: false })).toEqual(["cabinet--cursor-blink"]);
    expect(effectClasses({ scanlines: true, tubeGlow: true })).toEqual(["cabinet--tube-glow", "cabinet--scanlines"]);
    expect(effectClasses({})).toEqual([]);
  });

  it("never gives crackle a class", () => {
    expect(effectClasses({ crackle: true })).toEqual([]);
    expect(Object.keys(EFFECT_CLASSES)).toEqual(["tubeGlow", "grain", "scanlines", "cursorBlink"]);
  });
});
