// Theme palettes and the WCAG 2.x contrast formula (Req 10.5, 14.3). app/globals.css uses the same
// values; palette.test.ts checks both, so the contrast test covers the shipped CSS.
import type { ThemeName } from "./theme";

export interface Palette {
  background: string;
  surface: string;
  text: string;
  mutedText: string;
  accent: string;
  outline: string;
  lampOn: string;
  lampOff: string;
}

export const PALETTES: Readonly<Record<ThemeName, Palette>> = Object.freeze({
  evening: Object.freeze({
    background: "#1b120c",
    surface: "#2c1d12",
    text: "#f4e6cf",
    mutedText: "#cdb79a",
    accent: "#ffb347",
    outline: "#ffb347",
    lampOn: "#ff5a36",
    lampOff: "#5a4636",
  }),
  "late-night": Object.freeze({
    background: "#07090d",
    surface: "#0f1620",
    text: "#d7e3e8",
    mutedText: "#9fb3bd",
    accent: "#7fe0c4",
    outline: "#7fe0c4",
    lampOn: "#7fe0c4",
    lampOff: "#2a3a44",
  }),
});

/** CSS custom property name for each palette token. */
export const CSS_VARS: Readonly<Record<keyof Palette, string>> = Object.freeze({
  background: "--radio-bg",
  surface: "--radio-surface",
  text: "--radio-text",
  mutedText: "--radio-muted",
  accent: "--radio-accent",
  outline: "--radio-outline",
  lampOn: "--radio-lamp-on",
  lampOff: "--radio-lamp-off",
});

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.x contrast ratio, 1 to 21. */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const a = relativeLuminance(fgHex);
  const b = relativeLuminance(bgHex);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}
