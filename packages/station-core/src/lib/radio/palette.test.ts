import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_FIXTURE_DIR, PALETTES, type ThemeName } from "../../test/legacy-station";
import { CSS_VARS, contrastRatio, type Palette } from "./palette";

const THEMES: ThemeName[] = ["evening", "late-night"];

describe("palette contrast (Req 10.5, 14.3)", () => {
  it("contrastRatio matches known WCAG values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it.each(THEMES)("%s: text ≥ 4.5:1 and accent/outline ≥ 3:1 on background and surface", (theme) => {
    const p = PALETTES[theme];
    for (const bg of [p.background, p.surface]) {
      expect(contrastRatio(p.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.mutedText, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(p.accent, bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(p.outline, bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it("app/globals.css defines the same values as PALETTES", () => {
    const css = readFileSync(join(LEGACY_FIXTURE_DIR, "globals.css"), "utf8");
    for (const theme of THEMES) {
      const block = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1];
      expect(block, `missing [data-theme="${theme}"] block`).toBeDefined();
      for (const [token, name] of Object.entries(CSS_VARS) as [keyof Palette, string][]) {
        const value = new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(block!)?.[1];
        expect(value?.toLowerCase(), `${theme} ${name}`).toBe(PALETTES[theme][token]);
      }
    }
  });
});
