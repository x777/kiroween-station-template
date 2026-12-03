// Reads the custom properties a station's skin.css declares (test-only helper; station-template task 9.13): the
// --radio-* values under each [data-theme="<name>"] rule and the variables of :root, so each app's skin test can
// assert they equal skin.themes and skin.fonts of its config.

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The custom properties of one declaration block; a quoted value may hold semicolons (a data: URL). */
function customProperties(body: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*((?:"[^"]*"|'[^']*'|[^;"'])+);/g)) vars[m[1]!] = m[2]!.trim();
  return vars;
}

/** The custom properties of every rule whose whole selector is [data-theme="<name>"], by theme name. */
export function themeBlocksOf(css: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const m of stripComments(css).matchAll(/(?:^|[}\s])\[data-theme="([^"]+)"\]\s*\{([^}]*)\}/g)) {
    out[m[1]!] = { ...(out[m[1]!] ?? {}), ...customProperties(m[2]!) };
  }
  return out;
}

/** The custom properties of the :root rules. */
export function rootVarsOf(css: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of stripComments(css).matchAll(/(?:^|[}\s]):root\s*\{([^}]*)\}/g)) Object.assign(out, customProperties(m[1]!));
  return out;
}

/** The CSS without its comments, for checks on the rules alone. */
export const cssRules = stripComments;
