// Copy_Validator (Req 4.1 to 4.6, 4.8). Pure and total: every check runs, every violation is listed.
import type { ContentRules, CopyPrompt, ViolationCode } from "./types";
import { countWords } from "./words";

export type { ViolationCode };
export interface Violation {
  code: ViolationCode;
  detail?: string;
}
export type ValidationResult =
  | { ok: true; script: { text: string; mentions: string[] } }
  | { ok: false; violations: Violation[] };

/** Trim, collapse whitespace, strip one pair of quotes wrapping the whole reply. Never adds words. */
export function normalizeCopy(candidate: string): string {
  let t = String(candidate ?? "").replace(/\s+/g, " ").trim();
  const wrapped =
    (t.length >= 2 && t.startsWith('"') && t.endsWith('"') && !t.slice(1, -1).includes('"')) ||
    (t.length >= 2 && t.startsWith("\u201C") && t.endsWith("\u201D") && !/[\u201C\u201D]/.test(t.slice(1, -1)));
  if (wrapped) t = t.slice(1, -1).trim();
  return t;
}

/** Allowed strings that occur verbatim in text, in order of first occurrence. */
export function extractMentions(text: string, allowed: readonly string[]): string[] {
  const found: { m: string; at: number }[] = [];
  const seen = new Set<string>();
  for (const m of allowed) {
    if (typeof m !== "string" || m === "" || seen.has(m)) continue;
    const at = text.indexOf(m);
    if (at >= 0) {
      seen.add(m);
      found.push({ m, at });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.m);
}

/** Phrases inside straight or curly double quotes, plus a flag for unbalanced quote marks. */
export function quotedPhrases(text: string): { phrases: string[]; unbalanced: boolean } {
  const phrases: string[] = [];
  let rest = text.replace(/"([^"]*)"/g, (_, p: string) => {
    phrases.push(p);
    return " ";
  });
  rest = rest.replace(/\u201C([^\u201C\u201D"]*)\u201D/g, (_, p: string) => {
    phrases.push(p);
    return " ";
  });
  return { phrases, unbalanced: /["\u201C\u201D]/.test(rest) };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Case-insensitive whole-word matcher for a Banned_Terms term; inner whitespace matches any run. */
export function termMatcher(term: string): RegExp {
  const body = term.trim().split(/\s+/).map(escapeRe).join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "iu");
}

/** URL, www., bare name.tld, email, HTML/XML tag or angle bracket, Markdown syntax. */
const FORMAT_RULES: { re: RegExp; what: string }[] = [
  { re: /[a-z][a-z0-9+.-]*:\/\//i, what: "url" },
  { re: /\bwww\./i, what: "url" },
  { re: /[\p{L}\p{N}-]\.[a-z]{2,}(?![\p{L}])/iu, what: "domain" },
  { re: /\S@\S/, what: "email" },
  { re: /[<>]/, what: "markup" },
  { re: /[*`#_[\]|]|~~/, what: "markdown" },
];

export function formatProblems(text: string): string[] {
  return FORMAT_RULES.filter((r) => r.re.test(text)).map((r) => r.what);
}

/** Validates text with a caller-supplied mentions list (fallback lines, request reads, stored rows). */
export function validateScript(
  textIn: string,
  mentions: readonly string[],
  prompt: Pick<CopyPrompt, "allowedMentions" | "maxWords">,
  rules: ContentRules,
): ValidationResult {
  const text = normalizeCopy(textIn);
  const v: Violation[] = [];
  const allowed = new Set(prompt.allowedMentions.filter((m) => typeof m === "string" && m !== ""));

  const words = countWords(text);
  if (words < 1) v.push({ code: "empty" });
  if (words > prompt.maxWords) v.push({ code: "too-long", detail: `${words} > ${prompt.maxWords}` });

  for (const m of mentions) {
    if (typeof m !== "string" || !allowed.has(m)) v.push({ code: "unknown-mention", detail: String(m) });
    else if (!text.includes(m)) v.push({ code: "mention-not-in-text", detail: m });
  }

  // Besides the Allowed_Mentions, copy may quote only the station's own name (Content_Rules).
  const { phrases, unbalanced } = quotedPhrases(text);
  for (const p of phrases) if (!allowed.has(p) && p !== rules.stationName) v.push({ code: "unknown-mention", detail: p });
  if (unbalanced) v.push({ code: "unknown-mention", detail: "unbalanced quote" });

  for (const term of rules.bannedTerms) if (term.trim() && termMatcher(term).test(text)) v.push({ code: "banned-term", detail: term });
  for (const re of rules.bannedPatterns) {
    re.lastIndex = 0;
    if (re.test(text)) v.push({ code: "banned-term", detail: re.source });
    re.lastIndex = 0;
  }

  for (const what of formatProblems(text)) v.push({ code: "disallowed-format", detail: what });

  return v.length ? { ok: false, violations: v } : { ok: true, script: { text, mentions: [...mentions] } };
}

/** Normalizes whitespace, derives mentions with extractMentions, then validates. */
export function validateCopy(candidate: string, prompt: CopyPrompt, rules: ContentRules): ValidationResult {
  const text = normalizeCopy(candidate);
  return validateScript(text, extractMentions(text, prompt.allowedMentions), prompt, rules);
}
