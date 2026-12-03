import fc from "fast-check";
import { describe, it } from "vitest";
import { insideLate, lateOccurrence, NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import type { ScheduleItem } from "@station/core/lib/scheduler/types";
import { AIR_LEAD_MS, REQUEST_TTL_MS } from "./constants";
import { selectRequests } from "./selector";
import { arbScheduleCase, selectorContext } from "./testing/arbitraries";

/** Independent oracle: is the item the first music item after a DJ item that opens a late-night window occurrence? */
function isHandOffMusic(items: readonly ScheduleItem[], idx: number, cfg: Parameters<typeof insideLate>[1]): boolean {
  const slot = items[idx]!;
  if (!insideLate(slot.startMs, cfg)) return false;
  const occ = lateOccurrence(slot.startMs, cfg);
  const first = items.find((it) => it.startMs >= occ.startMs && it.blockId === "late-night");
  if (!first || first.type !== "dj") return false;
  const firstMusic = items.find((it) => it.startMs > first.startMs && it.type === "music");
  return firstMusic === slot;
}

function musicStrictlyBetween(items: readonly ScheduleItem[], a: number, b: number): number {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return items.slice(lo + 1, hi).filter((it) => it.type === "music").length;
}

describe("Request_Selector", () => {
  // Feature: listener-requests, Property 11: Selector slot rules
  it("Property 11: every assignment targets an eligible music slot, one record per slot and one slot per record", () => {
    let total = 0;
    fc.assert(
      fc.property(arbScheduleCase, (c) => {
        const ctx = selectorContext(c);
        const items = c.schedule.items;
        const sel = selectRequests({ ...ctx, active: c.records, airLog: { assignments: [] }, baseSchedule: c.schedule, stationTime: c.stationTime });
        total += sel.assignments.length;
        const slotIdx: number[] = [];
        const ids = new Set<string>();
        for (const a of sel.assignments) {
          const rec = c.records.find((r) => r.requestId === a.requestId)!;
          ok(!ids.has(a.requestId), () => `${a.requestId} assigned twice`);
          ids.add(a.requestId);
          ok(!sel.rejections.some((r) => r.requestId === a.requestId), "assigned and rejected");
          const idx = items.findIndex((it) => it.startMs === a.airedMs);
          ok(idx >= 0 && items[idx]!.type === "music", () => `${a.airedMs} is not a base music start`);
          const slot = items[idx]!;
          ok(slot.startMs >= c.stationTime + AIR_LEAD_MS, "slot inside the lead time");
          ok(slot.startMs <= rec.submittedMs + REQUEST_TTL_MS, "slot after the TTL");
          ok(c.inputs.playlist.entries.some((e) => e.file === rec.trackFile && e.blockId === slot.blockId), "track not in the slot block's playlist");
          ok(a.blockId === slot.blockId && a.personaId === slot.personaId, "assignment block/persona differ from the slot");
          ok(!isHandOffMusic(items, idx, c.inputs.blockConfig), () => `slot ${slot.id} is in the late-night hand-off sequence`);
          const gapCfg = c.inputs.blockConfig.blocks.find((b) => b.blockId === slot.blockId)!.playlistRules.minTrackGapForDj;
          const gap = gapCfg ?? 2;
          items.forEach((it, d) => {
            if (it.type === "dj") ok(musicStrictlyBetween(items, idx, d) >= gap, () => `slot ${slot.id} only ${musicStrictlyBetween(items, idx, d)} tracks from DJ ${it.id}`);
          });
          for (const other of slotIdx) ok(musicStrictlyBetween(items, idx, other) >= gap && other !== idx, "two slots too close or shared");
          slotIdx.push(idx);
        }
      }),
      { numRuns: NUM_RUNS },
    );
    ok(total > 0, "the generator never produced an assignment");
  }, 60_000);
});
