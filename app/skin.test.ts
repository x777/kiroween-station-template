// station-template task 9.13 (Req 9.1, 9.5): app/skin.css declares, under each [data-theme="<name>"], exactly the
// --radio-* custom properties of that theme in skin.themes of station.config.ts, with the config's values; the font
// stacks of skin.fonts in :root; and a style for each effect class the config turns on. The core's radio.css carries
// the structure, and the frozen fixture globals.css keeps the pre-split values for the baseline palette test.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { effectClasses } from "@station/core/lib/radio/effects";
import { cssRules, rootVarsOf, themeBlocksOf } from "@station/core/test/skin-css";
import { station } from "@/station";

const css = readFileSync(new URL("./skin.css", import.meta.url), "utf8");

describe("app/skin.css", () => {
  it("declares exactly the --radio-* values of every theme in skin.themes", () => {
    const blocks = themeBlocksOf(css);
    expect(Object.keys(blocks).sort()).toEqual(Object.keys(station.config.skin.themes).sort());
    for (const [theme, vars] of Object.entries(station.skin.cssVars)) expect(blocks[theme], theme).toEqual(vars);
  });

  it("declares the font stacks of skin.fonts", () => {
    const root = rootVarsOf(css);
    expect(root["--font-display"]).toBe(station.config.skin.fonts.display);
    expect(root["--font-type"]).toBe(station.config.skin.fonts.type);
  });

  it("styles each effect class the config turns on", () => {
    const rules = cssRules(css);
    const on = effectClasses(station.config.skin.effects);
    expect(on).toEqual(["cabinet--tube-glow", "cabinet--grain"]);
    for (const cls of on) expect(rules).toContain(`.${cls}`);
  });
});
