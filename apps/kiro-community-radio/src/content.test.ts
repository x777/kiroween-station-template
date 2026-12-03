// Kiro Community Radio's content (station-template task 15.7; Req 10.2, 12.1, 15.3): every Tier 1 slot is licensed and on air, every
// browser-made bed has its recipe's length, and no unchecked line reaches a Segment_Plan.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StationLinesFile } from "@station/core/config";
import { buildSegmentPlan } from "@station/core/lib/dj/segment-plan";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import config from "../station.config";
import kiroTips from "../content/dj/lines/kiro-tips.json";
import shoutOuts from "../content/dj/lines/shout-outs.json";
import licenses from "../content/licenses.json";
import playlist from "../content/schedule/playlist.json";
import { station } from "./station";

const app = new URL("../", import.meta.url);
const LINES: [string, StationLinesFile][] = [["dj/lines/kiro-tips.json", kiroTips], ["dj/lines/shout-outs.json", shoutOuts]];

describe("the Tier 1 track slots", () => {
  const music = licenses.assets.filter((row) => row.kind === "music");

  it("have an allowed licence row, a playlist entry and a file each", () => {
    const entries = playlist.entries.map((e) => e.file);
    expect(entries.length).toBeGreaterThan(0);
    expect(new Set(entries)).toEqual(new Set(music.map((row) => row.file)));
    for (const row of music) {
      expect(row.allowed, row.file).toBe(true);
      expect(existsSync(new URL(row.file, app)), row.file).toBe(true);
    }
  });

  it("cover every block", () => {
    expect(new Set(playlist.entries.map((e) => e.blockId))).toEqual(new Set(config.blocks.map((b) => b.id)));
  });
});

describe("the browser-made beds", () => {
  it("are licensed, have a recipe and last exactly as long as it", () => {
    const beds = config.blocks.flatMap((b) => b.beds);
    expect(beds.length).toBeGreaterThanOrEqual(config.blocks.length);
    for (const bed of beds) {
      const recipe = station.recipes?.[bed.file];
      expect(recipe?.totalMs, bed.file).toBe(bed.durationMs);
      expect(recipe?.events.length, bed.file).toBeGreaterThan(0);
      const row = licenses.assets.find((r) => r.file === bed.file);
      expect(row, bed.file).toMatchObject({ allowed: true, license: "CC0-1.0", generator: "procedural:web-audio" });
    }
  });
});

describe("the station lines", () => {
  it("reach a Segment_Plan only once the owner has checked them", () => {
    const plan = buildSegmentPlan({
      personas: station.personas,
      blockConfig: station.program.base.blockConfig,
      playlist: station.program.base.playlist,
      licenses: indexManifest(station.program.base.manifest),
      seed: "content",
      segmentTypes: config.segmentTypes,
      lines: new Map(LINES),
    });
    const checked = LINES.flatMap(([file, { lines }]) => lines.filter((l) => l.verifiedBy && l.verifiedOn).map((l) => `${file} ${l.id}`));
    expect(new Set(plan.flatMap((item) => (item.line ? [`${item.line.linesFile} ${item.line.id}`] : [])))).toEqual(new Set(checked));
  });

  it("would all air once checked: each passes the station's banned terms inside its host's template", async () => {
    const { validateScript } = await import("@station/core/lib/dj/copy-validator");
    const { lineCopy } = await import("@station/core/lib/dj/generate");
    const { estimateDurationMs } = await import("@station/core/lib/dj/words");
    for (const type of config.segmentTypes.filter((t) => t.source === "lines")) {
      const file = LINES.find(([path]) => path === type.linesFile)![1];
      const hosts = new Set(config.blocks.filter((b) => b.segmentKinds.includes(type.kind)).map((b) => b.personaId));
      for (const persona of station.personas.filter((p) => hosts.has(p.personaId))) {
        for (const line of file.lines) {
          const template = persona.lineTemplates?.[type.kind]?.[0];
          const text = lineCopy({ id: line.id, linesFile: type.linesFile!, text: line.text, ...(template ? { template } : {}) });
          const label = `${persona.personaId}: ${line.id}`;
          expect(validateScript(text, [], { allowedMentions: [], maxWords: persona.maxWords }, station.rules), label).toMatchObject({ ok: true });
          expect(estimateDurationMs(text), label).toBeGreaterThanOrEqual(8000);
        }
      }
    }
  });
});
