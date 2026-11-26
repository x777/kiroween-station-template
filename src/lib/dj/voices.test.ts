import { describe, expect, it } from "vitest";
import type { VoiceEntry, VoiceRegistry } from "./types";
import { isVoiceAllowed, parseVoiceRegistry } from "./voices";

const entry = (over: Partial<VoiceEntry> = {}): VoiceEntry => ({
  provider: "piper",
  voiceId: "v1",
  licenseName: "Public domain",
  licenseUrl: "https://example.org/card",
  publicUseAllowed: true,
  synthetic: true,
  ...over,
});
const reg = (...voices: VoiceEntry[]): VoiceRegistry => ({ voices });

describe("isVoiceAllowed (Req 6.4)", () => {
  it("allows a public-use entry with license name and URL", () => {
    expect(isVoiceAllowed(reg(entry()), "piper", "v1")).toBe(true);
  });
  it("refuses a missing entry", () => {
    expect(isVoiceAllowed(reg(entry()), "piper", "v2")).toBe(false);
    expect(isVoiceAllowed(reg(entry()), "piper", undefined)).toBe(false);
  });
  it("refuses publicUseAllowed: false", () => {
    expect(isVoiceAllowed(reg(entry({ publicUseAllowed: false })), "piper", "v1")).toBe(false);
  });
  it("refuses an empty license URL or name", () => {
    expect(isVoiceAllowed(reg(entry({ licenseUrl: "" })), "piper", "v1")).toBe(false);
    expect(isVoiceAllowed(reg(entry({ licenseName: " " })), "piper", "v1")).toBe(false);
  });
  it("refuses the wrong provider", () => {
    expect(isVoiceAllowed(reg(entry()), "cloudflare", "v1")).toBe(false);
  });
});

describe("parseVoiceRegistry", () => {
  it("requires synthetic: true", () => {
    const r = parseVoiceRegistry({ voices: [{ ...entry(), synthetic: false }] });
    expect(!r.ok && r.errors.join()).toContain("synthetic");
  });
  it("rejects an unknown provider", () => {
    expect(parseVoiceRegistry({ voices: [{ ...entry(), provider: "mystery" }] }).ok).toBe(false);
  });
});
