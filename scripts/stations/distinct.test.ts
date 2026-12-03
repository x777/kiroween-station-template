// station-template task 12.6 (Req 16.1, 16.4): the two shipped stations differ in palette, hosts, schedule and music. Any
// value they share here means one station is a copy of the other.
import { describe, expect, it } from "vitest";
import type { StationConfig } from "@station/core/config";
import godwoken from "../../apps/godwoken-air/station.config";
import kiro from "../../apps/kiro-community-radio/station.config";

const set = (values: readonly string[]) => new Set(values.map((v) => v.trim().toLowerCase()));
const shared = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].filter((x) => b.has(x));

const FACETS: Record<string, (c: StationConfig) => ReadonlySet<string>> = {
  "a theme palette": (c) => set(Object.values(c.skin.themes).map((t) => JSON.stringify(Object.entries(t).sort()))),
  "a persona id": (c) => set(c.personas.map((p) => p.id)),
  "a persona display name": (c) => set(c.personas.map((p) => p.displayName)),
  "the block grid": (c) => set([JSON.stringify(c.blocks.map((b) => b.start).sort())]),
  "a music style": (c) => set(Object.values(c.music.briefs).map((b) => b.style)),
};

describe("the two stations", () => {
  for (const [facet, of] of Object.entries(FACETS)) {
    it(`do not share ${facet}`, () => {
      expect(of(godwoken).size).toBeGreaterThan(0);
      expect(shared(of(godwoken), of(kiro))).toEqual([]);
      // The same comparison catches a station copied from the other.
      expect(shared(of(godwoken), of(structuredClone(godwoken)))).not.toEqual([]);
    });
  }
});
