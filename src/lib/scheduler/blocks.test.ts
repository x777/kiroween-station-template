import { describe, expect, it } from "vitest";
import { DAY_MS, blockAt, midnightUtc, parseHhMm, resolveBlockIntervals, windowOccurrenceAt, windowMs } from "./blocks";
import type { BlockConfig } from "./types";

const config = (startHhMm: string, endHhMm: string): BlockConfig => ({
  blocks: [
    { blockId: "evening", personaId: "evening-host", beds: [], playlistRules: { allowDjSlots: true } },
    { blockId: "late-night", personaId: "late-night-host", window: { startHhMm, endHhMm }, beds: [], playlistRules: { allowDjSlots: true } },
  ],
});

const at = (date: string, hhmm: string, extraMs = 0) => midnightUtc(date) + parseHhMm(hhmm) + extraMs;

describe("block windows", () => {
  it("maps a window inside one day", () => {
    const iv = resolveBlockIntervals("2026-11-26", config("01:00", "04:00"));
    expect(blockAt(at("2026-11-26", "00:59"), iv)).toBe("evening");
    expect(blockAt(at("2026-11-26", "01:00"), iv)).toBe("late-night");
    expect(blockAt(at("2026-11-26", "03:59", 59_999), iv)).toBe("late-night");
    expect(blockAt(at("2026-11-26", "04:00"), iv)).toBe("evening");
  });

  it("maps a window that crosses midnight as one interval", () => {
    const iv = resolveBlockIntervals("2026-11-26", config("23:00", "03:00"));
    expect(blockAt(at("2026-11-26", "22:59"), iv)).toBe("evening");
    expect(blockAt(at("2026-11-26", "23:00"), iv)).toBe("late-night");
    expect(blockAt(at("2026-11-27", "00:00"), iv)).toBe("late-night");
    expect(blockAt(at("2026-11-26", "02:59"), iv)).toBe("late-night");
    expect(blockAt(at("2026-11-26", "03:00"), iv)).toBe("evening");
    const crossing = iv.find((x) => x.startMs === at("2026-11-26", "23:00"));
    expect(crossing).toEqual({ blockId: "late-night", startMs: at("2026-11-26", "23:00"), endMs: at("2026-11-27", "03:00") });
  });

  it("intervals are contiguous and alternate", () => {
    const iv = resolveBlockIntervals("2026-11-26", config("23:00", "03:00"));
    for (let i = 1; i < iv.length; i++) {
      expect(iv[i]!.startMs).toBe(iv[i - 1]!.endMs);
      expect(iv[i]!.blockId).not.toBe(iv[i - 1]!.blockId);
    }
    expect(iv[0]!.startMs).toBe(midnightUtc("2026-11-26") - DAY_MS);
  });

  it("finds the occurrence containing an instant", () => {
    const w = windowMs({ startHhMm: "23:00", endHhMm: "03:00" });
    expect(windowOccurrenceAt(at("2026-11-27", "01:00"), w)).toEqual({ startMs: at("2026-11-26", "23:00"), endMs: at("2026-11-27", "03:00") });
    expect(windowOccurrenceAt(at("2026-11-27", "12:00"), w)).toBeNull();
  });

  it("treats a missing late-night window as all evening", () => {
    const iv = resolveBlockIntervals("2026-11-26", { blocks: [] });
    expect(iv).toHaveLength(1);
    expect(blockAt(at("2026-11-26", "23:30"), iv)).toBe("evening");
  });

  it("rejects bad dates and times", () => {
    expect(() => midnightUtc("2026-02-30")).toThrow();
    expect(() => parseHhMm("24:00")).toThrow();
  });
});
