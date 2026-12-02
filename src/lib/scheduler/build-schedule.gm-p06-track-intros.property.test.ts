// Feature: generated-music, Property 6: A track intro always leads straight into its own track
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { PERSONA, arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";
import type { ScheduleInputs, SegmentRow } from "./types";

const arbCase = arbScheduleInputs.chain(({ inputs }) => {
  const approved = inputs.playlist.entries.filter((e) => e.file.endsWith("-approved.mp3"));
  return fc
    .record({
      pick: fc.subarray(approved.map((_, i) => i)),
      durations: fc.array(fc.integer({ min: 8000, max: 45_000 }), { minLength: approved.length + 2, maxLength: approved.length + 2 }),
      stale: fc.subarray(["missing", "other-block"] as const),
    })
    .map(({ pick, durations, stale }) => {
      const intros: SegmentRow[] = pick.map((i, k) => ({
        segmentId: `ti-${k}`,
        personaId: PERSONA[approved[i]!.blockId],
        kind: "intro",
        assetFile: "",
        text: "Here is the next one, made right here at the station.",
        durationMs: durations[k]!,
        blockId: approved[i]!.blockId,
        trackFile: approved[i]!.file,
      }));
      const staleRows: SegmentRow[] = [];
      if (stale.includes("missing")) {
        staleRows.push({ segmentId: "stale-missing", personaId: PERSONA.evening, kind: "intro", assetFile: "", text: "Gone.", durationMs: 9000, blockId: "evening", trackFile: "public/audio/music/missing.mp3" });
      }
      const late = approved.find((e) => e.blockId === "late-night");
      if (stale.includes("other-block") && late) {
        staleRows.push({ segmentId: "stale-block", personaId: PERSONA.evening, kind: "intro", assetFile: "", text: "Wrong block.", durationMs: 9000, blockId: "evening", trackFile: late.file });
      }
      return { inputs, intros, staleRows };
    });
});

const withSegments = (inputs: ScheduleInputs, extra: SegmentRow[]): ScheduleInputs => ({ ...inputs, segments: { segments: [...inputs.segments.segments, ...extra] } });

describe("buildSchedule with track intros", () => {
  it("Property 6: intros play only right before their own track; intros of missing tracks change nothing", () => {
    let paired = 0;
    fc.assert(
      fc.property(arbCase, ({ inputs, intros, staleRows }) => {
        const all = [...intros, ...staleRows];
        const bySegment = new Map(all.map((s) => [s.segmentId, s]));
        const items = buildSchedule(withSegments(inputs, all)).schedule.items;
        items.forEach((it, i) => {
          if (i > 0) ok(it.startMs === items[i - 1]!.endMs, () => `${it.id}: timeline gap`);
          if (it.type !== "dj") return;
          const seg = bySegment.get(it.segmentId ?? "");
          const next = items[i + 1];
          if (it.introFor !== undefined) {
            paired++;
            ok(seg?.trackFile === it.introFor, () => `${it.id}: introFor without its track intro`);
            ok(next?.type === "music" && next.assetFile === it.introFor && next.blockId === it.blockId, () => `${it.id}: intro not followed by its track`);
            ok(items[i - 1]?.type !== "dj", () => `${it.id}: adjacent DJ items`);
          } else {
            ok(seg?.trackFile === undefined, () => `${it.id}: a track intro was used as a generic segment`);
          }
          ok(!staleRows.some((s) => s.segmentId === it.segmentId), () => `${it.id}: stale intro scheduled`);
        });
        // Unusable intros are ignored completely: same schedule as without them.
        if (staleRows.length) {
          const base = buildSchedule(withSegments(inputs, intros)).schedule;
          const stale = buildSchedule(withSegments(inputs, [...intros, ...staleRows])).schedule;
          ok(JSON.stringify(base) === JSON.stringify(stale), "stale intros changed the schedule");
        }
      }),
      { numRuns: NUM_RUNS },
    );
    ok(paired > 0, "no run scheduled a track intro");
  }, 120_000);
});
