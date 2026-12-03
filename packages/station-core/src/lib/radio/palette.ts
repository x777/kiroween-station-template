// Theme palette tokens and the WCAG 2.x contrast formula (Req 10.5, 14.3). The palettes themselves are station look
// values: skin.themes of the station config, which a station's skin.css declares as the CSS_VARS custom properties per
// [data-theme="<name>"] (station-template tasks 9.11 and 9.13). The validator checks every theme's contrast.

/** The eight colour tokens of a theme, each "#rrggbb" (PaletteTokens of the Config_Schema). */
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
