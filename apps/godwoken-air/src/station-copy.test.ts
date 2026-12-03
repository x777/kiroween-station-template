// Godwoken Air's tone and history (station-template task 11.7; Req 14.3, 14.6): nothing the station says or shows is
// spooky, and no unchecked history note reaches the air.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { StationLinesFile } from "@station/core/config";
import { buildSegmentPlan } from "@station/core/lib/dj/segment-plan";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import config from "../station.config";
import historyNotes from "../content/dj/lines/history-notes.json";
import { station } from "./station";

const read = (rel: string) => readFileSync(new URL(`../content/${rel}`, import.meta.url), "utf8");
const jsonFiles = (dir: string) => readdirSync(new URL(`../content/${dir}/`, import.meta.url)).filter((f) => f.endsWith(".json")).map((f) => `${dir}/${f}`);

const FORBIDDEN = ["haunt", "spooky", "eerie", "ghost", "horror", "gore", "after dark"];
/** The forbidden words in a text; "Holy Ghost" is the older English name of the Holy Spirit, as hymns have it. */
const spooky = (text: string) => FORBIDDEN.filter((word) => new RegExp(String.raw`\b${word}`, "i").test(text.replace(/\bHoly Ghost\b/gi, "")));

/** Every text of the config, its keys left out. */
const texts = (value: unknown): string[] =>
  typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];

describe("the station's words", () => {
  it("hold no spooky word in the config, the persona lines, the station lines or the aired segments", () => {
    const sources: [string, string][] = [
      ["station.config.ts", texts(config).join("\n")],
      ...["staff-announcer", "hostess", "vigil-keeper"].map((id): [string, string] => [id, read(`personas/${id}.lines.json`)]),
      ...jsonFiles("dj/lines").map((f): [string, string] => [f, read(f)]),
      ["dj-segments", station.program.base.segments.segments.map((s) => s.text).join("\n")],
    ];
    for (const [name, text] of sources) expect(spooky(text), name).toEqual([]);
  });

  it("name the forbidden subjects in the voice rules only to rule them out", () => {
    const lines = read("dj/voice-rules.md").split("\n").filter((line) => spooky(line).length > 0);
    for (const line of lines) expect(line).toMatch(/\b(no|never)\b/i);
  });

  it("tell a hymn's Holy Ghost from a ghost", () => {
    expect(spooky("Praise Father, Son and Holy Ghost.")).toEqual([]);
    expect(spooky("A ghostly, haunted hour After Dark")).toEqual(["haunt", "ghost", "after dark"]);
  });
});

describe("history notes", () => {
  const plan = (file: StationLinesFile) =>
    buildSegmentPlan({
      personas: station.personas,
      blockConfig: station.program.base.blockConfig,
      playlist: station.program.base.playlist,
      licenses: indexManifest(station.program.base.manifest),
      seed: "test",
      segmentTypes: config.segmentTypes,
      lines: new Map([["dj/lines/history-notes.json", file]]),
    }).filter((item) => item.kind === "history-note");

  it("reach the Segment_Plan only with verifiedBy and verifiedOn", () => {
    const shipped: StationLinesFile = historyNotes;
    const checked = new Set(shipped.lines.filter((l) => l.verifiedBy && l.verifiedOn).map((l) => l.id));
    expect(new Set(plan(shipped).map((item) => item.line?.id))).toEqual(checked);

    const verified = { lines: shipped.lines.map((l) => ({ ...l, verifiedBy: "owner", verifiedOn: "2026-12-01" })) };
    expect(new Set(plan(verified).map((item) => item.blockId))).toEqual(new Set(["hearthside-evening", "all-hallows-eve"]));
    expect(plan({ lines: verified.lines.map((line) => ({ ...line, verifiedOn: undefined })) })).toEqual([]);
  });
});
