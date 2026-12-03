// Feature: generated-music, Property 7: A request never takes the slot of an announced track
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import type { BlockConfig } from "@station/core/lib/scheduler/types";
import { selectRequests } from "./selector";
import { arbScheduleCase, selectorContext } from "./testing/arbitraries";

const gapZero = (cfg: BlockConfig): BlockConfig => ({
  ...cfg,
  blocks: cfg.blocks.map((b) => ({ ...b, playlistRules: { ...b.playlistRules, minTrackGapForDj: 0 } })),
});

describe("Request_Selector and track intros", () => {
  it("Property 7: no assignment targets the music item right after a DJ item with introFor", () => {
    let protectedSlots = 0;
    let assigned = 0;
    fc.assert(
      fc.property(arbScheduleCase, fc.array(fc.boolean(), { maxLength: 64 }), fc.boolean(), (c, marks, zero) => {
        const items = c.schedule.items.map((it, i, all) => {
          const next = all[i + 1];
          return it.type === "dj" && next?.type === "music" && next.assetFile && marks[i % Math.max(1, marks.length)] ? { ...it, introFor: next.assetFile } : it;
        });
        const base = { ...c.schedule, items };
        const ctx = selectorContext(c);
        const sel = selectRequests({ ...ctx, ...(zero ? { blockConfig: gapZero(ctx.blockConfig) } : {}), active: c.records, airLog: { assignments: [] }, baseSchedule: base, stationTime: c.stationTime });
        for (const a of sel.assignments) {
          assigned++;
          const idx = items.findIndex((it) => it.type === "music" && it.startMs === a.airedMs);
          ok(idx >= 0, "assignment not on a base music start");
          ok(items[idx - 1]?.introFor === undefined, () => `request ${a.requestId} replaced the announced track at ${items[idx]!.id}`);
        }
        protectedSlots += items.filter((it) => it.introFor !== undefined).length;
      }),
      { numRuns: NUM_RUNS },
    );
    ok(protectedSlots > 0 && assigned > 0, "the generator never produced intros or assignments");
  }, 60_000);
});
