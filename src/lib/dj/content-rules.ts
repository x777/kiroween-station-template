// Content_Rules: the steering text from .kiro/steering/dj-voice.md plus Banned_Terms (Req 4.5).
import type { BannedTermsFile, ContentRules } from "./types";

export type BannedTermsResult = { ok: true; value: BannedTermsFile } | { ok: false; errors: string[] };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Validate content/personas/banned-terms.json. Invalid regex sources are errors naming the index. */
export function parseBannedTerms(json: unknown): BannedTermsResult {
  const errors: string[] = [];
  if (!isObj(json)) return { ok: false, errors: ["banned-terms: must be an object with `terms` and `patterns`"] };
  const terms = json.terms;
  const patterns = json.patterns;
  if (!Array.isArray(terms)) errors.push("banned-terms.terms: must be an array of strings");
  else terms.forEach((t, i) => {
    if (typeof t !== "string" || t.trim() === "") errors.push(`banned-terms.terms[${i}]: must be a non-empty string`);
  });
  if (!Array.isArray(patterns)) errors.push("banned-terms.patterns: must be an array of strings");
  else patterns.forEach((p, i) => {
    if (typeof p !== "string" || p === "") {
      errors.push(`banned-terms.patterns[${i}]: must be a non-empty string`);
      return;
    }
    try {
      new RegExp(p, "i");
    } catch (e) {
      errors.push(`banned-terms.patterns[${i}]: invalid regex (${(e as Error).message})`);
    }
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { terms: [...(terms as string[])], patterns: [...(patterns as string[])] } };
}

/** Remove a leading YAML front matter block. */
export function stripFrontMatter(text: string): string {
  return text.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "").trim();
}

export function buildContentRules(voiceRulesText: string, banned: BannedTermsFile): ContentRules {
  return {
    voiceRules: stripFrontMatter(voiceRulesText),
    bannedTerms: [...banned.terms],
    bannedPatterns: banned.patterns.map((p) => new RegExp(p, "i")),
  };
}

/** One-paragraph summary of Banned_Terms for prompts. */
export function bannedSummary(rules: ContentRules): string {
  const terms = rules.bannedTerms.length ? rules.bannedTerms.join("; ") : "none";
  return `Never use these words or phrases: ${terms}. Never mention sponsors, ads, brands, real people, news, weather or real-world time.`;
}
