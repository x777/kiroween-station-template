// The visual effects of a station's skin (station-template task 9.12; Req 9.1). Each skin.effects flag that is on puts
// one class on the radio cabinet, and the station's own skin.css gives the class its look, so the core holds no effect
// style. Crackle is a sound, played by the browser ports, so it has no class.
import type { SkinEffect } from "../config/schema";

/** The cabinet class of each visual effect, in the order the classes are written. */
export const EFFECT_CLASSES: Readonly<Record<Exclude<SkinEffect, "crackle">, string>> = Object.freeze({
  tubeGlow: "cabinet--tube-glow",
  grain: "cabinet--grain",
  scanlines: "cabinet--scanlines",
  cursorBlink: "cabinet--cursor-blink",
});

/** The classes of the effects that are on (a flag left out is off). */
export function effectClasses(effects: Readonly<Partial<Record<SkinEffect, boolean>>>): string[] {
  return (Object.keys(EFFECT_CLASSES) as (keyof typeof EFFECT_CLASSES)[]).filter((e) => effects[e] === true).map((e) => EFFECT_CLASSES[e]);
}
