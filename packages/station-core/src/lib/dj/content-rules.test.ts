import { describe, expect, it } from "vitest";
import { buildContentRules, parseBannedTerms, stripFrontMatter } from "./content-rules";

describe("parseBannedTerms", () => {
  it("names the index of an invalid regex source", () => {
    const r = parseBannedTerms({ terms: ["promo code"], patterns: ["\\bok\\b", "(unclosed"] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.join("\n")).toContain("patterns[1]");
  });

  it("rejects a non-object and empty terms", () => {
    expect(parseBannedTerms(null).ok).toBe(false);
    const r = parseBannedTerms({ terms: [""], patterns: [] });
    expect(!r.ok && r.errors.join("\n")).toContain("terms[0]");
  });
});

describe("buildContentRules", () => {
  it("strips YAML front matter from the steering text", () => {
    const text = "---\ninclusion: fileMatch\nfileMatchPattern: [\"**/dj/**\"]\n---\n\n# DJ voice rules\nBe kind.";
    expect(stripFrontMatter(text)).toBe("# DJ voice rules\nBe kind.");
    const rules = buildContentRules(text, { terms: ["a b"], patterns: ["x+"] });
    expect(rules.voiceRules.startsWith("# DJ voice rules")).toBe(true);
    expect(rules.bannedPatterns[0]!.flags).toContain("i");
  });

  it("leaves text without front matter unchanged", () => {
    expect(stripFrontMatter("# Rules\n---\nnot front matter")).toBe("# Rules\n---\nnot front matter");
  });
});
