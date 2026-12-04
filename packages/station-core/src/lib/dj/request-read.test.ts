import { describe, expect, it } from "vitest";
import { committedContent } from "../../test/dj-content";
import { DJ_SEGMENT_MIN_MS } from "./constants";
import { composeRequestRead, dedicationForRead } from "./request-read";
import { estimateDurationMs } from "./words";

const content = committedContent();
const EVENING_T = Date.UTC(2026, 11, 3, 20, 0);
const LATE_T = Date.UTC(2026, 11, 3, 23, 30);
const EVENING_TRACK = "public/audio/music/placeholder-evening-01.wav";
const LATE_TRACK = "public/audio/music/placeholder-late-night-01.wav";

const compose = (over: Partial<{ displayName: string; dedication: string; trackFile: string; requestId: string }>, slotStartMs = EVENING_T) =>
  composeRequestRead({
    request: { requestId: "r1", displayName: "Night Owl", dedication: "", trackFile: EVENING_TRACK, ...over },
    slotStartMs,
    personas: content.personas,
    blockConfig: content.blockConfig,
    playlist: content.playlist,
    licenses: content.licenses,
    rules: content.rules,
  });

describe("composeRequestRead with committed personas (Req 11)", () => {
  it("reads a request without a dedication in the evening host's voice", () => {
    const r = compose({});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.read.personaId).toBe("evening-host");
    expect(r.read.text).toContain("Night Owl");
    expect(r.read.text).toContain('"Placeholder Tone, Evening 1"');
    expect(r.read.segmentId).toBe("request-r1");
    expect(r.read.kind).toBe("request-read");
  });

  it("includes the dedication when there is one", () => {
    const r = compose({ dedication: "for everyone working the night shift" });
    expect(r.ok && r.read.text).toContain("for everyone working the night shift");
  });

  it.each([
    ["Love you.", "Love you"],
    ["Hello!!", "Hello"],
    ["wow...", "wow"],
    ["wow\u2026", "wow"],
    ["plain", "plain"],
    ["see you soon ...  ", "see you soon"],
    ["are you up? ! ", "are you up"],
    ["Mr. Owl, it is late; hi", "Mr. Owl, it is late; hi"],
    ["?!...", ""],
  ])("reads the dedication %j as %j, with only the template's punctuation after it", (dedication, read) => {
    expect(dedicationForRead(dedication)).toBe(read);
    expect(dedicationForRead(read)).toBe(read);
    const r = compose({ dedication });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.read.text).not.toMatch(/[.,;:!?\u2026]\s*[.,;:!?\u2026]/u);
    if (read) expect(r.read.text).toContain(`${read}.`);
  });

  it("drops a dedication that would run too long", () => {
    const long = Array.from({ length: 120 }, () => "softly").join(" ");
    const r = compose({ dedication: long });
    expect(r.ok).toBe(true);
    expect(r.ok && r.read.text).not.toContain("softly softly");
  });

  it("appends the closing line to a short read", () => {
    const evening = content.personas[0]!;
    const short = { ...evening, requestRead: { ...evening.requestRead, withoutDedication: ["{name} asked for {title} by {artist}."] } };
    const r = composeRequestRead({
      request: { requestId: "r2", displayName: "Owl", dedication: "", trackFile: EVENING_TRACK },
      slotStartMs: EVENING_T,
      personas: [short, content.personas[1]!],
      blockConfig: content.blockConfig,
      playlist: content.playlist,
      licenses: content.licenses,
      rules: content.rules,
    });
    expect(r.ok && r.read.text).toBe(`Owl asked for "Placeholder Tone, Evening 1" by Godwoken Air (placeholder). ${evening.requestRead.closingLine}`);
    expect(r.ok && estimateDurationMs(r.read.text)).toBeGreaterThanOrEqual(DJ_SEGMENT_MIN_MS);
  });

  it("refuses a dedication with a banned term", () => {
    expect(compose({ dedication: "use promo code night" })).toEqual({ ok: false, error: "copy-rejected" });
  });

  it("uses the late-night host and late-night catalog after 23:00 UTC", () => {
    const r = compose({ trackFile: LATE_TRACK }, LATE_T);
    expect(r.ok && r.read.personaId).toBe("late-night-host");
    expect(compose({ trackFile: EVENING_TRACK }, LATE_T)).toEqual({ ok: false, error: "track-not-in-catalog" });
  });

  it("strips quotes and angle brackets from listener text", () => {
    const r = compose({ displayName: 'Mo "the" <Owl>' });
    expect(r.ok && r.read.text).toContain("Mo the Owl");
  });
});
