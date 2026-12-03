import { describe, expect, it } from "vitest";
import { readJson } from "@station/core/test/dj-content";
import { loadModerationRules, moderate, normalizeText } from "./moderation";

const rules = loadModerationRules(readJson("content/requests/moderation.json"), readJson("content/personas/banned-terms.json"));

describe("normalizeText (Req 3.1)", () => {
  it("applies NFKC, strips control characters, collapses whitespace and trims", () => {
    expect(normalizeText("  \uff2e\uff49\uff47\uff48\uff54\t\tO\u200bwl \u0007 ")).toBe("Night Owl");
    expect(normalizeText("\ufb01ne\u00a0day")).toBe("fine day");
    expect(normalizeText("line\r\nbreak")).toBe("line break");
  });
});

describe("moderate (Req 3.2 to 3.7)", () => {
  it("measures length after normalization: 32/33 and 200/201", () => {
    expect(moderate(`  ${"a".repeat(32)}  `, "", rules).ok).toBe(true);
    expect(moderate("a".repeat(33), "", rules)).toEqual({ ok: false, reason: "name_too_long" });
    expect(moderate("Ada", `${"d".repeat(200)}\u0000`, rules).ok).toBe(true);
    expect(moderate("Ada", "d".repeat(201), rules)).toEqual({ ok: false, reason: "message_too_long" });
  });

  it("checks in order name_missing, name_too_long, name_disallowed, message_too_long, message_disallowed", () => {
    expect(moderate(" \u200b ", "x".repeat(300), rules)).toEqual({ ok: false, reason: "name_missing" });
    expect(moderate("www.".repeat(10), "x".repeat(300), rules)).toEqual({ ok: false, reason: "name_too_long" });
    expect(moderate("www.x.com", "x".repeat(300), rules)).toEqual({ ok: false, reason: "name_disallowed" });
    expect(moderate("Ada", `${"x".repeat(300)} www.x.com`, rules)).toEqual({ ok: false, reason: "message_too_long" });
    expect(moderate("Ada", "see www.x.com", rules)).toEqual({ ok: false, reason: "message_disallowed" });
  });

  it.each([
    "visit https://example.org",
    "night.fm",
    "write me@example.org",
    "call 555-123-4567",
    "<b>hi</b>",
    "[here](x)",
    "**loud**",
    "a SPONSORED   by line",
    "listening on spotify",
    "\uff33\uff50\uff4f\uff54\uff49\uff46\uff59 fan",
  ])("rejects %j as a dedication", (text) => {
    expect(moderate("Ada", text, rules)).toEqual({ ok: false, reason: "message_disallowed" });
  });

  it("matches rule terms on whole words only", () => {
    expect(moderate("Ada", "the newsstand by the river", rules).ok).toBe(true);
    expect(moderate("Ada", "the news by the river", rules)).toEqual({ ok: false, reason: "message_disallowed" });
  });

  it("returns the normalized strings on success", () => {
    expect(moderate("  Night\u00a0 Owl ", " for the  late shift ", rules)).toEqual({ ok: true, name: "Night Owl", dedication: "for the late shift" });
  });

  it("loads the committed moderation.json and banned-terms.json and names a bad pattern", () => {
    expect(rules.terms).toContain("sponsored by");
    expect(rules.terms).toContain("idiot");
    expect(() => loadModerationRules({ terms: [], patterns: ["("] }, { terms: [], patterns: [] })).toThrow(/moderation\.patterns\[0\]/);
  });
});
