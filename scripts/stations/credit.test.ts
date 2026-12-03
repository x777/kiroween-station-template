// station-template task 14.4 (Req 12.3, 12.4): while a model's CC0 check is not recorded, a station that airs its tracks
// names the model and says the music is machine-generated, and claims neither CC0 nor the public domain.
import { describe, expect, it } from "vitest";
import { LICENCE_POLICY } from "@station/core/lib/licenses/policy";
import type { LicenseRow } from "@station/core/lib/licenses/types";
import { generatedMusicCredit } from "@station/core/lib/music/credits";
import godwoken from "../../apps/godwoken-air/station.config";
import kiro from "../../apps/kiro-community-radio/station.config";

const generated = (generator: string): LicenseRow => {
  const model = LICENCE_POLICY.models[generator]!;
  return { file: "public/audio/music/gen-a-01.mp3", kind: "music", title: "A", artist: "Band", license: model.licence, sourceUrl: model.licenceUrl, dateAdded: "2026-12-01", allowed: true, generator };
};

describe.each([
  ["Godwoken Air", godwoken],
  ["Kiro Community Radio", kiro],
])("the music credit of %s", (_name, config) => {
  it("discloses each model and claims no CC0 it has not checked", () => {
    for (const [generator, model] of Object.entries(LICENCE_POLICY.models)) {
      const credit = generatedMusicCredit({ version: 1, assets: [generated(generator)] }, config.music.creditText);
      expect(credit).toContain(`machine-generated`);
      expect(credit).toContain(`with ${model.display}`);
      if (!model.cc0Verified) expect(credit).not.toMatch(/CC0|public domain/i);
    }
  });

  it("is not shown without generated music", () => {
    expect(generatedMusicCredit({ version: 1, assets: [] }, config.music.creditText)).toBeUndefined();
  });
});
