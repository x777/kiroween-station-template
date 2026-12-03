// station-template task 9.13 (Req 2.1, 9.1): the core's radio.css holds the radio's structure only. It declares no
// --radio-* value and no theme rule, holds no colour literal, font stack or station word, and styles no effect class,
// so every station's look lives in its own skin.css. The package exports it for the apps.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EFFECT_CLASSES } from "../../lib/radio/effects";
import { LEGACY_STATION_CONFIG } from "../../test/legacy-station";
import { cssRules, themeBlocksOf } from "../../test/skin-css";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "radio.css"), "utf8");
const rules = cssRules(css);

describe("radio.css", () => {
  it("declares no --radio-* value and no rule for a theme", () => {
    expect(rules).not.toMatch(/--radio-[\w-]+\s*:/);
    expect(rules).not.toMatch(/\[data-theme/);
    expect(themeBlocksOf(css)).toEqual({});
  });

  it("holds no colour literal, and every font comes from the skin's font variables", () => {
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(rules).not.toMatch(/--font-(?:display|type)\s*:/);
    for (const m of rules.matchAll(/font-family\s*:\s*([^;]+);/g)) expect(m[1]).toMatch(/^var\(--font-(?:display|type)\)$/);
  });

  it("styles no effect class and names nothing of the legacy station", () => {
    for (const cls of Object.values(EFFECT_CLASSES)) expect(rules).not.toContain(cls);
    const { identity, skin } = LEGACY_STATION_CONFIG;
    for (const word of [identity.name, identity.tagline, skin.copy.guide.name, ...Object.keys(skin.themes)]) expect(css).not.toContain(word);
    for (const palette of Object.values(skin.themes)) for (const value of Object.values(palette)) expect(rules.toLowerCase()).not.toContain(value.toLowerCase());
  });

  it("is exported for the apps", () => {
    const pkg = JSON.parse(readFileSync(join(here, "..", "..", "..", "package.json"), "utf8")) as { exports: Record<string, string> };
    expect(pkg.exports["./components/radio/radio.css"]).toBe("./src/components/radio/radio.css");
  });
});
