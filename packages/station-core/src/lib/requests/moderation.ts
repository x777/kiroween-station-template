// Moderator (Req 3). Rule-based and pure: no LlmProvider, network or file access (Req 3.11).
// The length limits are the station's Request_Rules (station-template task 9.14), today's by default.
import { termMatcher } from "../dj/copy-validator";
import type { RejectReason } from "./reject-reason";
import { DEFAULT_REQUEST_RULES, type RequestRules } from "./rules";

export interface ModerationRules {
  terms: string[];
  patterns: RegExp[];
}

export type ModerationField = "name" | "dedication";
export type ModerationReject = Extract<
  RejectReason,
  "name_missing" | "name_too_long" | "name_disallowed" | "message_too_long" | "message_disallowed"
>;
export type ModerationResult = { ok: true; name: string; dedication: string } | { ok: false; reason: ModerationReject };

const WHITESPACE_CONTROLS = /[\t\n\v\f\r\u0085\u2028\u2029]/g;
/** Control (Cc) and format (Cf: zero-width, bidi overrides) characters. */
const CONTROL_CHARS = /[\p{Cc}\p{Cf}]/gu;
const MAX_PASSES = 8;

function normalizeOnce(s: string): string {
  return s
    .replace(WHITESPACE_CONTROLS, " ")
    .replace(CONTROL_CHARS, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * NFKC, strip control characters, collapse whitespace runs to one space, trim (Req 3.1).
 * Applied to a fixed point so it is idempotent even when removing a character lets NFKC
 * compose a new sequence (Req 3.9). Total: any input gives a string.
 */
export function normalizeText(s: string): string {
  let cur = typeof s === "string" ? s : "";
  for (let i = 0; i < MAX_PASSES; i++) {
    const next = normalizeOnce(cur);
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

/** Length in Unicode code points. */
export const charLength = (s: string): number => [...s].length;

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function readList(json: unknown, file: string): { terms: string[]; patterns: RegExp[] } {
  if (!isObj(json)) throw new Error(`${file}: must be an object with \`terms\` and \`patterns\``);
  const { terms, patterns } = json;
  if (!Array.isArray(terms)) throw new Error(`${file}.terms: must be an array of strings`);
  if (!Array.isArray(patterns)) throw new Error(`${file}.patterns: must be an array of strings`);
  const outTerms = terms.map((t, i) => {
    if (typeof t !== "string" || t.trim() === "") throw new Error(`${file}.terms[${i}]: must be a non-empty string`);
    return t.trim();
  });
  const outPatterns = patterns.map((p, i) => {
    if (typeof p !== "string" || p === "") throw new Error(`${file}.patterns[${i}]: must be a non-empty string`);
    try {
      return new RegExp(p, "iu");
    } catch {
      try {
        return new RegExp(p, "i");
      } catch (e) {
        throw new Error(`${file}.patterns[${i}]: invalid regex (${(e as Error).message})`);
      }
    }
  });
  return { terms: outTerms, patterns: outPatterns };
}

/** Moderation_Rules = moderation.json ∪ banned-terms.json, from parsed JSON (Req 3.5, 3.6, 3.11). */
export function loadModerationRules(moderation: unknown, bannedTerms: unknown): ModerationRules {
  const a = readList(moderation, "moderation");
  const b = readList(bannedTerms, "banned-terms");
  return { terms: [...new Set([...a.terms, ...b.terms])], patterns: [...a.patterns, ...b.patterns] };
}

// Disallowed formats (Req 3.5, 3.6). Checked on normalized text.
/** Any "://" (scheme URLs). */
const URL_SCHEME = /:\/\//u;
const WWW = /(?<![\p{L}\p{N}])www\./iu;
/** Bare `name.tld`: a dot between a letter/digit and two or more letters. */
const BARE_DOMAIN = /[\p{L}\p{N}-]\.\p{L}{2,}(?![\p{L}])/u;
/** An "@" touching any non-space character (emails and handles). */
const EMAIL = /\S@|@\S/u;
/** Seven or more digits, counting across spaces, dots, dashes, slashes and brackets. */
const PHONE = /\p{Nd}(?:[\s.\-/()]*\p{Nd}){6,}/u;
const MARKUP: readonly RegExp[] = [
  /<[\p{L}/!?][^>]*>/u, // HTML/XML tag
  /\]\(/u, // Markdown link or image
  /`/u, // inline code
  /\*\*|__|~~/u, // bold / strike
  /\*[^\s*][^*]*\*/u, // *emphasis*
  /(?<![\p{L}\p{N}_])_[^\s_][^_]*_(?![\p{L}\p{N}_])/u, // _emphasis_
  /&(?:[a-z]+|#\d+|#x[0-9a-f]+);/iu, // HTML entity
];

const matchers = new Map<string, RegExp>();
function matcherFor(term: string): RegExp {
  let re = matchers.get(term);
  if (!re) matchers.set(term, (re = termMatcher(term)));
  return re;
}

/** True when normalized text contains a rule entry, URL, email, 7+ digit run or markup. */
export function isDisallowed(text: string, rules: ModerationRules): boolean {
  if (text === "") return false;
  if (URL_SCHEME.test(text) || WWW.test(text) || BARE_DOMAIN.test(text)) return true;
  if (EMAIL.test(text) || PHONE.test(text)) return true;
  if (MARKUP.some((re) => re.test(text))) return true;
  if (rules.terms.some((t) => matcherFor(t).test(text))) return true;
  return rules.patterns.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

/**
 * Normalize and check a display name and dedication. The first failing rule wins, in the
 * order name_missing, name_too_long, name_disallowed, message_too_long, message_disallowed.
 * On success returns the normalized strings, which are all the Request_API stores (Req 3.8).
 * The length limits are `limits.displayNameMax` and `limits.dedicationMax`.
 */
export function moderate(rawName: string, rawDedication: string, rules: ModerationRules, limits: RequestRules = DEFAULT_REQUEST_RULES): ModerationResult {
  const name = normalizeText(rawName);
  const dedication = normalizeText(rawDedication);
  if (name === "") return { ok: false, reason: "name_missing" };
  if (charLength(name) > limits.displayNameMax) return { ok: false, reason: "name_too_long" };
  if (isDisallowed(name, rules)) return { ok: false, reason: "name_disallowed" };
  if (charLength(dedication) > limits.dedicationMax) return { ok: false, reason: "message_too_long" };
  if (isDisallowed(dedication, rules)) return { ok: false, reason: "message_disallowed" };
  return { ok: true, name, dedication };
}
