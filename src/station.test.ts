// station-template task 9.2 (Req 2.3, 4.3, 9.1): the root app runs one station config through createStation. Until
// task 11 re-themes the station, that config holds exactly the legacy fixture config, so the baseline tests that read
// the fixture describe the station this app serves. Task 11 replaces the deep-equal test with shipped-config tests.
import { describe, expect, it } from "vitest";
import { stationValidate } from "@station/core/config";
import legacyConfig from "@station/core/test/fixtures/legacy-station/station.config";
import config from "../station.config";
import { loadCommittedContent } from "../app/api/requests/_lib/content";
import { metadata } from "../app/layout";
import { station } from "./station";

describe("the root station config", () => {
  it("validates", () => {
    expect(stationValidate(config)).toEqual({ ok: true, problems: [] });
  });

  it("deep-equals the legacy fixture config", () => {
    expect(config).toEqual(legacyConfig);
  });
});

describe("src/station.ts", () => {
  it("hands the config to createStation, which validated it", () => {
    expect(station.config).toEqual(config);
    expect(station.personaNames).toEqual({ "evening-host": "Mara Vell", "late-night-host": "The Night Clerk" });
    expect(station.personas.map((p) => [p.personaId, p.blockId, p.maxWords])).toEqual([
      ["evening-host", "evening", 70],
      ["late-night-host", "late-night", 60],
    ]);
  });

  it("gives the schedule the config's seed and the station's name to the DJ rules", () => {
    expect(station.program.base.seed).toBe(config.seed);
    expect(station.rules.stationName).toBe(config.identity.name);
    expect(station.requests.base).toBe(station.program.base);
  });

  it("feeds the Request_API from the same station", () => {
    expect(loadCommittedContent()).toBe(station.requests);
  });

  it("takes the layout metadata from site", () => {
    expect(metadata).toEqual({ title: config.site.title, description: config.site.description });
    expect(config.site).toEqual({ title: "Godwoken Air", description: "A 24/7 web radio station with AI DJs, listener requests and a late-night show." });
  });
});
