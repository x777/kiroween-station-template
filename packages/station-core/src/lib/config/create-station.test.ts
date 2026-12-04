// station-template task 7.8 (Req 4.2, 4.3) and 7.4 (Req 3.11, 7.1): createStation loads the root station into the
// same personas and programme the app builds today, and throws one StationConfigError listing every Field_Path
// problem of the cross-file checks: a missing or unparsable lines file, a playlist entry with a block id outside the
// grid, a missing or unparsable moderation file. Task 8.7 (Req 3.4, 5.3): the scheduler gets the normalised grid.
import { describe, expect, it } from "vitest";
import { committedContent, readJson } from "../../test/dj-content";
import { loadRadioContent } from "../../test/radio-content";
import { rootStationConfig, rootStationContent } from "../../test/station-config";
import { normalizeBlocks, type NormalizedBlockConfig } from "../scheduler/block-grid";
import { buildSchedule } from "../scheduler/build-schedule";
import { parseBlockConfig } from "../scheduler/load-inputs";
import { blockGridOf } from "./block-grid";
import { createStation, type Station } from "./create-station";
import { StationConfigError } from "./errors";
import type { StationConfig, StationContent } from "./schema";
import { validateStationConfig } from "./validate";

/** The error createStation throws, or a failure when it returns. */
function thrown(config: StationConfig, content: StationContent): StationConfigError {
  let station: Station | undefined;
  try {
    station = createStation({ config, content });
  } catch (err) {
    expect(err).toBeInstanceOf(StationConfigError);
    return err as StationConfigError;
  }
  throw new Error(`createStation returned a station for ${station.config.identity.name}`);
}

const paths = (err: StationConfigError) => err.errors.map((e) => e.path);

/** The block config createStation hands the scheduler: normalizeBlocks output (task 8.7). */
const gridOf = (station: Station) => station.program.base.blockConfig as NormalizedBlockConfig;

/** A config that declares a `tip` lines kind, so the loader looks for its lines file. */
function withTips(): StationConfig {
  const config = rootStationConfig();
  config.segmentTypes.push({ kind: "tip", source: "lines", linesFile: "dj/lines/tips.json", placement: { betweenTracks: true } });
  return config;
}

describe("createStation on the root station", () => {
  it("merges each persona config with its lines file into today's personas", () => {
    const station = createStation({ config: rootStationConfig(), content: rootStationContent() });
    expect(station.personas).toEqual(committedContent().personas);
    expect(station.personaNames).toEqual({ "evening-host": "Mara Vell", "late-night-host": "The Night Clerk" });
  });

  it("builds the programme the radio builds from the same files, with the normalised grid as the block config", () => {
    const station = createStation({ config: rootStationConfig(), content: rootStationContent() });
    const radio = loadRadioContent();
    const blockConfig = gridOf(station);
    const legacyBlocks = radio.program.base.blockConfig;
    expect({ ...station.program.base, blockConfig: legacyBlocks, licencePolicy: undefined }).toEqual(radio.program.base);
    // Task 8.7: the adapter output through normalizeBlocks, with the windows of the legacy block-config.json ...
    expect(legacyBlocks).toEqual(parseBlockConfig(readJson("content/schedule/block-config.json")));
    expect(blockConfig).toMatchObject(normalizeBlocks(legacyBlocks));
    expect(blockConfig.blocks.map((b) => [b.blockId, b.window, b.handOffIn, b.overrunMs])).toEqual([
      ["evening", { startHhMm: "03:00", endHhMm: "23:00" }, false, undefined],
      ["late-night", { startHhMm: "23:00", endHhMm: "03:00" }, true, 600_000],
    ]);
    // ... so the station runs the same days as the radio.
    for (const scheduleDate of ["2026-11-26", "2026-11-27", "2026-12-31"]) {
      expect(buildSchedule({ ...station.program.base, scheduleDate })).toEqual(buildSchedule({ ...radio.program.base, scheduleDate }));
    }
    expect(station.program.overlay.blockConfig).toBe(blockConfig);
    expect(station.program.resolve.blockConfig).toBe(blockConfig);
    expect(station.requests.blockConfig).toBe(blockConfig);
    expect(station.requests.base).toBe(station.program.base);
    expect(station.requests.personas).toBe(station.personas);
    // Every block has a label for the request slip: its showLabel, else its show name.
    expect(Object.keys(station.requests.showLabels!)).toEqual(station.config.blocks.map((b) => b.id));
    for (const label of Object.values(station.requests.showLabels!)) expect(label).toMatch(/^[^{}]+$/);
    expect(station.personaNames).toEqual(radio.personaNames);
  });

  it("reads the legacy block-config.json when the content has one, normalised the same way", () => {
    const content = { ...rootStationContent(), blockConfig: readJson("content/schedule/block-config.json") };
    const station = createStation({ config: rootStationConfig(), content });
    expect(station.program.base.blockConfig).toEqual(normalizeBlocks(parseBlockConfig(content.blockConfig)));
  });

  it("runs a grid of any size: a third block hosted by the evening persona", () => {
    const config = rootStationConfig();
    config.blocks.push({ ...structuredClone(config.blocks[0]!), id: "morning", name: "the morning show", start: "08:00" });
    const station = createStation({ config, content: rootStationContent() });
    expect(gridOf(station).blocks.map((b) => [b.blockId, b.window.startHhMm, b.window.endHhMm])).toEqual([
      ["evening", "03:00", "08:00"],
      ["late-night", "23:00", "03:00"],
      ["morning", "08:00", "23:00"],
    ]);
    expect(station.personas.map((p) => [p.personaId, p.blockId])).toEqual([
      ["evening-host", "evening"],
      ["late-night-host", "late-night"],
    ]);
    const { items } = buildSchedule({ ...station.program.base, scheduleDate: "2026-11-26" }).schedule;
    const at = (hhmm: string) => items.find((it) => it.startMs <= Date.parse(`2026-11-26T${hhmm}:00Z`) && Date.parse(`2026-11-26T${hhmm}:00Z`) < it.endMs)!;
    expect([at("02:00").blockId, at("05:00").blockId, at("12:00").blockId, at("23:30").blockId]).toEqual(["late-night", "evening", "morning", "late-night"]);
    expect(at("12:00").personaId).toBe("evening-host");
  });

  it("resolves the skin into CSS custom properties per theme", () => {
    const station = createStation({ config: rootStationConfig(), content: rootStationContent() });
    expect(Object.keys(station.skin.cssVars)).toEqual(["evening", "late-night"]);
    expect(station.skin.cssVars.evening).toMatchObject({ "--radio-bg": "#1b120c", "--radio-text": "#f4e6cf", "--radio-lamp-off": "#5a4636" });
    expect(station.skin.copy.guide.name).toBe("Wisp");
  });

  it("the adapter hands the scheduler every block in config order, with handOffIn always set", () => {
    const validation = validateStationConfig(rootStationConfig());
    if (!validation.ok) throw new Error(validation.errors.map((e) => e.message).join("\n"));
    const grid = blockGridOf(validation.config);
    expect(grid.blocks.map((b) => [b.blockId, b.start, b.personaId, b.themeName, b.handOffIn])).toEqual([
      ["evening", "03:00", "evening-host", "evening", false],
      ["late-night", "23:00", "late-night-host", "late-night", true],
    ]);
    expect(grid.blocks[1]).toMatchObject({ name: "the late-night show", showLabel: "After Dark with {persona}", overrunMs: 600_000 });
    expect(grid.blocks[0]!.segmentKinds).toEqual(["intro", "back-announce", "station-ident", "request-read"]);
  });
});

describe("createStation fails fast with Field_Path errors", () => {
  it("throws the validator's whole list for an invalid config, before reading any content", () => {
    const config = rootStationConfig();
    config.dial.station = 2000;
    config.blocks[1]!.start = "24:00";
    const err = thrown(config, {} as StationContent);
    const validation = validateStationConfig(config);
    expect(err.errors).toEqual(validation.ok ? [] : validation.errors);
    expect(err.message).toBe(
      'The station config has 2 problems:\n- dial.station: 2000 is outside the band [875, 1080].\n- blocks[1].start: "24:00" is not a valid HH:MM UTC time.',
    );
  });

  it("a persona lines file missing from the content", () => {
    const content = rootStationContent();
    delete content.personaLines["late-night-host"];
    const err = thrown(rootStationConfig(), content);
    expect(err.errors).toEqual([
      {
        path: "personas[1].linesFile",
        message: 'personas[1].linesFile: "personas/late-night-host.json" is missing from the station content (personaLines["late-night-host"]).',
      },
    ]);
  });

  it("a persona lines file that does not parse, and the hand-off line the late-night persona needs", () => {
    const content = rootStationContent();
    const late = structuredClone(content.personaLines["late-night-host"]) as { fallbackLines: Record<string, string[]>; requestRead: Record<string, unknown> };
    delete late.fallbackLines["hand-off"];
    content.personaLines["late-night-host"] = late;
    expect(thrown(rootStationConfig(), content).errors.map((e) => e.message)).toEqual([
      "personas[1].linesFile: personas/late-night-host.json fallbackLines.hand-off: the late-night persona needs a hand-off line.",
    ]);
    late.requestRead.closingLine = "";
    expect(thrown(rootStationConfig(), content).errors.map((e) => e.message)).toEqual([
      "personas[1].linesFile: personas/late-night-host.json requestRead.closingLine: must be a non-empty string.",
    ]);
  });

  it("a segment lines file that is missing or does not parse", () => {
    expect(thrown(withTips(), rootStationContent()).errors.map((e) => e.message)).toEqual([
      'segmentTypes[5].linesFile: "dj/lines/tips.json" is missing from the station content.',
    ]);
    const content = { ...rootStationContent(), lines: { "dj/lines/tips.json": { lines: [{ id: "steering", text: "" }, { id: "steering", text: "Hooks run on events." }] } } };
    expect(thrown(withTips(), content).errors.map((e) => e.message)).toEqual([
      "segmentTypes[5].linesFile: dj/lines/tips.json lines[0].text: must be a non-empty string.",
      'segmentTypes[5].linesFile: dj/lines/tips.json lines[1].id: "steering" duplicates lines[0].id; each line needs a unique id.',
    ]);
    const verified = { lines: [{ id: "steering", text: "Steering files hold your conventions.", verifiedBy: "owner", verifiedOn: "2026-12-01", sourceUrl: "https://kiro.dev/docs/steering/" }] };
    expect(createStation({ config: withTips(), content: { ...rootStationContent(), lines: { "dj/lines/tips.json": verified } } }).personas).toHaveLength(2);
  });

  it("a playlist entry whose block id is not in the grid", () => {
    const content = rootStationContent();
    const playlist = structuredClone(content.playlist) as { entries: { blockId: string }[] };
    playlist.entries[3]!.blockId = "morning";
    content.playlist = playlist;
    expect(thrown(rootStationConfig(), content).errors).toEqual([
      { path: "content.playlist.entries[3].blockId", message: 'content.playlist.entries[3].blockId: "morning" is not a block in the grid ("evening", "late-night").' },
    ]);
  });

  it("a moderation file that is missing or does not parse", () => {
    const missing = rootStationContent();
    delete (missing as Partial<StationContent>).moderation;
    expect(thrown(rootStationConfig(), missing).errors.map((e) => e.message)).toEqual([
      'requests.moderationFile: "requests/moderation.json" is missing from the station content.',
    ]);
    const broken = { ...rootStationContent(), moderation: { terms: "idiot", patterns: [] } };
    expect(thrown(rootStationConfig(), broken).errors.map((e) => e.message)).toEqual([
      "requests.moderationFile: requests/moderation.json terms: must be an array of strings.",
    ]);
  });

  it("names a content file that the existing parsers reject", () => {
    const content = { ...rootStationContent(), segments: { segments: [{ segmentId: "x" }] }, bannedTerms: { terms: ["ok", " "], patterns: ["("] } };
    expect(thrown(rootStationConfig(), content).errors.map((e) => e.message)).toEqual([
      "content.bannedTerms.terms[1]: must be a non-empty string.",
      expect.stringMatching(/^content\.bannedTerms\.patterns\[0\]: invalid regex \(/),
      "content.segments[0]: personaId must be a string.",
    ]);
  });

  it("throws once with every cross-file error", () => {
    const content = rootStationContent();
    delete content.personaLines["evening-host"];
    content.moderation = { terms: [], patterns: "x" };
    const playlist = structuredClone(content.playlist) as { entries: { blockId: string }[] };
    playlist.entries[0]!.blockId = "matinee";
    content.playlist = playlist;
    const err = thrown(withTips(), content);
    expect(paths(err)).toEqual(["personas[0].linesFile", "segmentTypes[5].linesFile", "requests.moderationFile", "content.playlist.entries[0].blockId"]);
    expect(err.message.split("\n")).toEqual(["The station content has 4 problems:", ...err.errors.map((e) => `- ${e.message}`)]);
  });
});
