// Feature: station-template, multi-block run of broadcast-engine Property 18: DJ segment slots are valid, bounded, persona-matched and well placed
// The check of build-schedule.p18-dj-slots on random Block_Grids (station-template task 8.11): every dj item is a
// manifest segment with approved audio or stored text, keeps its measured duration within [8000, 45000] ms, carries
// the persona of the block containing its start, sits between two music items or opens a block occurrence, and never
// touches another dj item.
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 18: DJ segment slots are valid, bounded, persona-matched and well placed", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs, oracle }) => {
        const segs = new Map(inputs.segments.segments.map((s) => [s.segmentId, s]));
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        const persona = new Map(inputs.blockConfig.blocks.map((b) => [b.blockId, b.personaId]));
        const items = buildSchedule(inputs).schedule.items;
        const prevOf = (i: number) => (i > 0 ? items[i - 1] : inputs.carryOverItem);
        const prevBlock = (i: number) => prevOf(i)?.blockId ?? oracle.blockAt(items[0]!.startMs - 1);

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
  }, 60_000);
});
