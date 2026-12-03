import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, insideLate, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 18: For all built schedules, every dj item references a Segment_Manifest segment with an approved audio file or stored text, has a duration equal to that segment's measured duration within [8000, 45000] ms, has a personaId equal to the persona of the block containing its start, sits only between two music items or at the start of a block occurrence, and is never adjacent to another dj item.
  it("Property 18: DJ segment slots are valid, bounded, persona-matched and well placed", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const segs = new Map(inputs.segments.segments.map((s) => [s.segmentId, s]));
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        const persona = new Map(inputs.blockConfig.blocks.map((b) => [b.blockId, b.personaId]));
        const items = buildSchedule(inputs).schedule.items;
        const prevOf = (i: number) => (i > 0 ? items[i - 1] : inputs.carryOverItem);
        const prevBlock = (i: number) => {
          const p = prevOf(i);
          if (p) return p.blockId;
          return insideLate(items[0]!.startMs - 1, inputs.blockConfig) ? "late-night" : "evening";
        };

        items.forEach((it, i) => {
          if (it.type !== "dj") return;
          const seg = segs.get(it.segmentId!);
          ok(seg, () => `${it.id}: unknown segment ${it.segmentId}`);
          const row = it.assetFile !== undefined ? rows.get(it.assetFile) : undefined;
          const audioOk = it.assetFile === seg.assetFile && row?.allowed === true && row.kind === "dj";
          const textOk = it.speechText !== undefined && it.speechText === seg.text && seg.text.trim() !== "";
          ok(audioOk || textOk, () => `${it.id}: neither approved audio nor stored text`);
          ok(it.durationMs === seg.durationMs, () => `${it.id}: duration differs from the manifest`);
          ok(it.durationMs >= DJ_SEGMENT_MIN_MS && it.durationMs <= DJ_SEGMENT_MAX_MS, () => `${it.id}: ${it.durationMs} ms out of bounds`);
          ok(it.personaId === persona.get(it.blockId) && seg.personaId === it.personaId, () => `${it.id}: persona mismatch`);
          ok(seg.blockId === it.blockId, () => `${it.id}: segment block mismatch`);

          const prev = prevOf(i);
          const next = items[i + 1];
          const betweenMusic = prev?.type === "music" && next?.type === "music";
          const blockStart = prevBlock(i) !== it.blockId;
          ok(betweenMusic || blockStart, () => `${it.id}: placed mid-block without music on both sides`);
          ok(prev?.type !== "dj" && next?.type !== "dj", () => `${it.id}: adjacent to another dj slot`);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
