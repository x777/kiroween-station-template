import { describe, expect, it } from "vitest";
import blockConfigJson from "../../test/fixtures/legacy-station/content/schedule/block-config.json";
import licensesJson from "../../test/fixtures/legacy-station/content/licenses.json";
import playlistJson from "../../test/fixtures/legacy-station/content/schedule/playlist.json";
import { midnightUtc } from "./blocks";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "./load-inputs";
import { scheduleForStationTime, type BaseScheduleInputs } from "./schedule-for-time";

const base = (): BaseScheduleInputs => ({
  seed: "godwoken-air",
  playlist: parsePlaylist(playlistJson),
  manifest: parseLicenseManifest(licensesJson),
  segments: { segments: [] },
  blockConfig: parseBlockConfig(blockConfigJson),
});

const MIDNIGHT = midnightUtc("2026-11-27");

describe("scheduleForStationTime", () => {
  it("returns the previous day just before midnight and the new day just after", () => {
    const b = base();
    const before = scheduleForStationTime(MIDNIGHT - 1, b);
    const after = scheduleForStationTime(MIDNIGHT, b);
    expect(before.schedule.date).toBe("2026-11-26");
    expect(after.schedule.date).toBe("2026-11-27");
    expect(after.schedule.items[0]!.startMs).toBe(before.schedule.items.at(-1)!.endMs);
  });

  it("memoises by date", () => {
    const b = base();
    expect(scheduleForStationTime(MIDNIGHT + 1_000, b)).toBe(scheduleForStationTime(MIDNIGHT + 3_600_000, b));
  });

  it("needs no carry-over because each day ends exactly at midnight, even with tracks longer than a day", () => {
    const b = base();
    const long: BaseScheduleInputs = {
      ...b,
      playlist: { entries: [{ file: b.playlist.entries[0]!.file, blockId: "evening", durationMs: 90_000_000 }] },
    };
    const before = scheduleForStationTime(MIDNIGHT - 1, long);
    const after = scheduleForStationTime(MIDNIGHT + 5, long);
    expect(before.schedule.items.at(-1)!.endMs).toBe(MIDNIGHT);
    expect(after.schedule.date).toBe("2026-11-27");
    expect(after.schedule.items[0]!.startMs).toBe(MIDNIGHT);
  });
});
