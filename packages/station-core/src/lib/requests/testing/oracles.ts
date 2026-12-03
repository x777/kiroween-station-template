// Independent detectors for request property tests. Written separately from moderation.ts on
// purpose: simple character-level rules, at most as strict as the Moderator.

/** "scheme://", "www." or a dotted name ending in two or more ASCII letters. */
export function oracleHasUrl(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes("://")) return true;
  if (lower.startsWith("www.") || lower.includes(" www.")) return true;
  return /[a-z0-9-]\.[a-z]{2,}(?![a-z])/.test(lower);
}

/** A space-free token with an "@" that has a character on both sides. */
export function oracleHasEmail(text: string): boolean {
  return text.split(" ").some((tok) => {
    const at = tok.indexOf("@");
    return at > 0 && at < tok.length - 1;
  });
}

/** Seven ASCII digits once spaces, dots, dashes, slashes and brackets are removed. */
export function oracleHasPhone(text: string): boolean {
  const squashed = text.replace(/[ .\-/()]/g, "");
  let run = 0;
  for (const c of squashed) {
    run = c >= "0" && c <= "9" ? run + 1 : 0;
    if (run >= 7) return true;
  }
  return false;
}

/** A tag "<x...>", a Markdown link "](", a backtick or "**". */
export function oracleHasMarkup(text: string): boolean {
  const open = text.search(/<[A-Za-z/!?]/);
  if (open >= 0 && text.indexOf(">", open) > open) return true;
  return text.includes("](") || text.includes("`") || text.includes("**");
}

/** Whole-word, case-insensitive (ASCII) term match; words are letters and digits. */
export function oracleHasTerm(text: string, term: string): boolean {
  const hay = text.toLowerCase();
  const needle = term.toLowerCase().trim().replace(/\s+/g, " ");
  if (!needle) return false;
  const isWord = (c: string) => c !== "" && /[\p{L}\p{N}]/u.test(c);
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    if (!isWord(at === 0 ? "" : hay[at - 1]!) && !isWord(hay[at + needle.length] ?? "")) return true;
  }
  return false;
}

/** No control or format characters, no whitespace other than single inner spaces. */
export function oracleIsNormalized(text: string): boolean {
  if (text !== text.trim() || text.includes("  ")) return false;
  for (const c of text) {
    const cp = c.codePointAt(0)!;
    if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || [0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202e, 0x2066, 0xfeff, 0xad].includes(cp)) return false;
    if (/\s/.test(c) && c !== " ") return false;
  }
  return text === text.normalize("NFKC");
}
