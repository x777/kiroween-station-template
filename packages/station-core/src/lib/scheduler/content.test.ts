// End-to-end check of the real content files: they parse, every scheduled asset exists on
// disk with a license row, and a full day plays with no excluded entries.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import licensesJson from "../../test/fixtures/legacy-station/content/licenses.json";
import segmentsJson from "../../test/fixtures/legacy-station/content/dj-segments/manifest.json";
import blockConfigJson from "../../test/fixtures/legacy-station/content/schedule/block-config.json";
import playlistJson from "../../test/fixtures/legacy-station/content/schedule/playlist.json";
import { indexManifest } from "../licenses/index-manifest";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "./load-inputs";
import { resolvePlayback } from "./resolve-playback";
import { scheduleForStationTime } from "./schedule-for-time";

// The legacy station's folder, which holds the frozen content/ and public/ (station-template task 10.3).
const root = join(__dirname, "../../test/fixtures/legacy-station");
const base = {
  seed: "godwoken-air",
  playlist: parsePlaylist(playlistJson),
  manifest: parseLicenseManifest(licensesJson),
  segments: parseSegmentManifest(segmentsJson),
  blockConfig: parseBlockConfig(blockConfigJson),
};

describe("station content", () => {
  it("builds a full day from the content files", () => {
    const t = Date.UTC(2026, 11, 3, 23, 30);
    const result = scheduleForStationTime(t, base);
    expect(result.excluded).toEqual([]);
    const items = result.schedule.items;
    expect(items.some((it) => it.blockId === "late-night" && it.type === "music")).toBe(true);
    // The first hand-off in the manifest opens the late-night block (generated rows sort first).
    expect(items.some((it) => it.type === "dj" && it.personaId === "late-night-host" && /hand-off/.test(it.segmentId ?? ""))).toBe(true);
    for (const file of new Set(items.flatMap((it) => (it.assetFile ? [it.assetFile] : [])))) {
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    const now = resolvePlayback(result.schedule, t, new Set(), { licenses: indexManifest(base.manifest), blockConfig: base.blockConfig });
    expect(now.blockId).toBe("late-night");
    expect(now.personaId).toBe("late-night-host");
  });

  it("keeps every DJ segment inside the length bounds", () => {
    for (const s of base.segments.segments) {
      expect(s.durationMs).toBeGreaterThanOrEqual(DJ_SEGMENT_MIN_MS);
      expect(s.durationMs).toBeLessThanOrEqual(DJ_SEGMENT_MAX_MS);
    }
  });
});
