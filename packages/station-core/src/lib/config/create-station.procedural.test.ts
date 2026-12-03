// station-template task 13.6 (Req 4.3, 10.2): createStation builds the recipes of music.procedural and checks every
// `procedural:` bed against its recipe, with Field_Path errors that name the exact length.
import { describe, expect, it } from "vitest";
import { rootStationConfig, rootStationContent } from "../../test/station-config";
import { createStation } from "./create-station";
import { StationConfigError } from "./errors";
import type { StationConfig, StationContent, TuneFile } from "./schema";

const TUNE_FILE = "music/procedural/air.json";
const tune: TuneFile = { id: "air", title: "Air", firstPublished: 1700, source: "A hymnal", referenceUrl: "https://example.org/air", melody: [[67, 1], [null, 1], [69, 2]] };

/** The legacy station with a procedural hymn bed (4 beats at 60 bpm and the organ's 120 ms release) and a stinger. */
function withProcedural(beds: { file: string; durationMs: number }[]): { config: StationConfig; content: StationContent } {
  const config = rootStationConfig();
  config.music.procedural = {
    beds: [{ id: "air-organ", style: "tune", tuneFile: TUNE_FILE, voice: "organ", bpm: 60, level: 0.4 }],
    stingers: [{ id: "bell", style: "stinger", notes: [79, 74, 67], noteMs: 600, voice: "chime", level: 0.3 }],
  };
  config.blocks[1]!.beds.push(...beds);
  return { config, content: { ...rootStationContent(), tunes: { [TUNE_FILE]: tune } } };
}

function problems(input: { config: StationConfig; content: StationContent }): string[] {
  try {
    createStation(input);
    return [];
  } catch (err) {
    if (!(err instanceof StationConfigError)) throw err;
    return err.errors.map((e) => e.message);
  }
}

describe("createStation on procedural beds", () => {
  it("hands the radio each recipe by its asset key when every bed has its recipe's exact length", () => {
    const station = createStation(withProcedural([{ file: "procedural:air-organ", durationMs: 4120 }, { file: "procedural:bell", durationMs: 3400 }]));
    expect(Object.keys(station.recipes ?? {})).toEqual(["procedural:air-organ", "procedural:bell"]);
    expect(station.recipes?.["procedural:air-organ"]?.totalMs).toBe(4120);
  });

  it("names the exact length on a mismatch, and a bed without a preset", () => {
    expect(problems(withProcedural([{ file: "procedural:air-organ", durationMs: 4000 }, { file: "procedural:whistle", durationMs: 1000 }]))).toEqual([
      "blocks[1].beds[2].durationMs: 4000 does not match procedural:air-organ (4120 ms).",
      'blocks[1].beds[3].file: "procedural:whistle" is not a preset of music.procedural.',
    ]);
  });

  it("names a tune file that is missing or does not parse, and says nothing more about its beds", () => {
    const bed = [{ file: "procedural:air-organ", durationMs: 1 }];
    const missing = withProcedural(bed);
    delete missing.content.tunes;
    expect(problems(missing)).toEqual([`music.procedural.beds[0].tuneFile: "${TUNE_FILE}" is missing from the station content.`]);
    const broken = withProcedural(bed);
    broken.content.tunes = { [TUNE_FILE]: { ...tune, melody: [[200, 1], [60, 0]], harmony: [{ atBeat: 0, midi: [] }] } };
    expect(problems(broken).map((m) => m.slice(0, 73))).toEqual([
      "music.procedural.beds[0].tuneFile: music/procedural/air.json melody[0]: m",
      "music.procedural.beds[0].tuneFile: music/procedural/air.json melody[1]: m",
      "music.procedural.beds[0].tuneFile: music/procedural/air.json harmony[0]: ",
    ]);
  });
});
