// Independent checks for DJ property tests. Written separately from the implementation on
// purpose: simple, character-level rules that are at most as strict as the validator.

/** Whitespace tokens with an ASCII or Unicode letter or digit. */
export function oracleWordCount(text: string): number {
  return text.split(/[ \t\n\r\f\v\u00a0\u2000-\u200a\u2028\u2029\u3000\u1680\u202f\u205f\ufeff]+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

/** Phrases between pairs of straight double quotes, scanning left to right. */
export function oracleStraightQuoted(text: string): string[] {
  const out: string[] = [];
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '"') continue;
    if (open < 0) open = i;
    else {
      out.push(text.slice(open + 1, i));
      open = -1;
    }
  }
  return out;
}

/** True when the text contains a term as a whole word, ignoring ASCII case. */
export function oracleHasTerm(text: string, term: string): boolean {
  const hay = text.toLowerCase();
  const needle = term.toLowerCase().trim();
  if (!needle) return false;
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : hay[at - 1]!;
    const after = hay[at + needle.length] ?? "";
    const isWordChar = (c: string) => c !== "" && /[\p{L}\p{N}]/u.test(c);
    if (!isWordChar(before) && !isWordChar(after)) return true;
    from = at + 1;
  }
}

/** Obvious URL, email or markup markers. */
export function oracleHasFormat(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("://") ||
    lower.includes("www.") ||
    /[a-z0-9]@[a-z0-9]/i.test(text) ||
    text.includes("<") ||
    text.includes(">") ||
    text.includes("](") ||
    text.includes("**") ||
    text.includes("`") ||
    /(^|\s)#/.test(text) ||
    /\b[a-z0-9-]+\.(com|org|net|io|fm|radio|dev)\b/i.test(text)
  );
}
