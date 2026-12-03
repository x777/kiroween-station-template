// The shipped station (station-template task 11.6; Req 4.3, 9.2): station.config.ts and content/ load through
// createStation, every theme is readable, and the page takes its words from the config. The load comes first, so broken
// content fails here with its Field_Path before any other test trips over it.
import { describe, expect, it } from "vitest";
import { stationValidate } from "@station/core/config";
import { contrastRatio } from "@station/core/lib/radio/palette";
import config from "../station.config";

describe("the shipped station", () => {
  it("loads: a problem names its Field_Path", async () => {
    const problem = await import("./station").then(
      () => undefined,
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    expect(problem).toBeUndefined();
  });

  it("has a valid config", () => {
    expect(stationValidate(config)).toEqual({ ok: true, problems: [] });
  });

  it("reaches 4.5:1 for text and 3:1 for accents in every theme", () => {
    for (const [name, theme] of Object.entries(config.skin.themes)) {
      for (const ground of [theme.background, theme.surface]) {
        for (const ink of [theme.text, theme.mutedText]) expect(contrastRatio(ink, ground), `${name}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
        for (const ink of [theme.accent, theme.outline]) expect(contrastRatio(ink, ground), `${name}: ${ink} on ${ground}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("gives every block a host on air, with segments for each of them", async () => {
    const { station } = await import("./station");
    for (const block of config.blocks) {
      const own = station.program.base.segments.segments.filter((s) => s.blockId === block.id);
      expect(own.length, block.id).toBeGreaterThan(0);
      for (const s of own) expect([s.personaId, block.segmentKinds.includes(s.kind)], s.segmentId).toEqual([block.personaId, true]);
    }
  });

  it("takes the page title and description from site", async () => {
    const { metadata } = await import("../app/layout");
    expect(metadata).toEqual({ title: config.site.title, description: config.site.description });
  });
});
