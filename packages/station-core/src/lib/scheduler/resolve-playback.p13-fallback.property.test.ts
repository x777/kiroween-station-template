import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { resolvePlayback } from "./resolve-playback";
import { arbScheduleInputs, arbStationTime, arbUnavailableSet } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";
import type { ResolveContext, ScheduleItem } from "./types";

const arbCase = arbScheduleInputs.chain(({ inputs }) => {
  const { schedule } = buildSchedule(inputs);
  return fc.record({
    inputs: fc.constant(inputs),
    schedule: fc.constant(schedule),
    t: arbStationTime(schedule),
    unavailable: arbUnavailableSet(schedule),
    withContext: fc.boolean(),
  });
});

describe("resolvePlayback", () => {
  // Feature: broadcast-engine, Property 13: For all schedules, Station_Times T, and sets of unavailable asset paths, resolvePlayback returns a Now_Playing whose item is a Playable_Item, whose blockId and personaId match that item, whose fallback (when substituted) covers only the remaining time and ends at or before the replaced item's endMs, whose fallback choice follows the order (next approved in-block music → ident → DJ bed → bounded silence), and whose resulting gap between consecutive playable items does not exceed DEAD_AIR_BOUND_MS.
  it("Property 13: safe, in-slot, bounded fallback", () => {
    fc.assert(
      fc.property(arbCase, ({ inputs, schedule, t, unavailable, withContext }) => {
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        const context: ResolveContext | undefined = withContext
          ? { licenses: indexManifest(inputs.manifest), blockConfig: inputs.blockConfig }
          : undefined;
        const resolve = (time: number) => resolvePlayback(schedule, time, unavailable, context);
        const usable = (file: string | undefined) => !!file && !unavailable.has(file) && rows.get(file)?.allowed === true;

        const r = resolve(t);
        const orig = schedule.items.find((it) => it.startMs <= t && t < it.endMs)!;
        const it = r.item;

        ok(r.status !== "error", () => `unexpected error ${r.errorCode}`);
        ok(it.startMs <= t && t < it.endMs && r.offsetMs === t - it.startMs, "item does not contain T");
        ok(it.startMs >= orig.startMs && it.endMs <= orig.endMs, "fallback leaves the replaced slot");
        ok(r.blockId === it.blockId && it.blockId === orig.blockId, "block id mismatch");
        ok(r.personaId === it.personaId && it.personaId === orig.personaId, "persona id mismatch");

        // Playable_Item: bounded silence, an approved available asset, or a DJ slot read aloud.
        if (it.type === "silence") ok(it.durationMs <= DEAD_AIR_BOUND_MS, "silence longer than the bound");
        else if (r.status === "speech-fallback") ok(it === orig && it.type === "dj" && r.speechText === orig.speechText, "bad speech fallback");
        else ok(usable(it.assetFile), () => `${it.type} ${it.assetFile} is not playable`);

        if (r.status === "ok") ok(it === orig, "ok status must return the scheduled item");

        // Fallback order: in-block music, then idents, then beds, then silence.
        const inBlockMusic = schedule.items.some(
          (x) => x.type === "music" && x.blockId === orig.blockId && x.assetFile !== orig.assetFile && usable(x.assetFile),
        );
        const identPool: ScheduleItem["assetFile"][] = context
          ? inputs.blockConfig.blocks.flatMap((b) => b.beds.map((bed) => bed.file)).filter((f) => rows.get(f)?.kind === "ident")
          : schedule.items.filter((x) => x.type === "ident").map((x) => x.assetFile);
        const identAvailable = identPool.some((f) => f !== orig.assetFile && usable(f));
        if (r.status === "fallback") {
          if (it.type !== "music") ok(!inBlockMusic, "skipped available in-block music");
          if (it.type === "bed") ok(!identAvailable, "skipped an available ident");
        }
        if (r.status === "no-legal-audio") {
          ok(it.type === "silence" && !inBlockMusic && !identAvailable, "no-legal-audio while legal audio exists");
        }

        // Gap: a silence is never next to another silence unless legal audio has run out.
        if (it.type === "silence" && r.status !== "no-legal-audio") {
          const first = schedule.items[0]!.startMs;
          const last = schedule.items[schedule.items.length - 1]!.endMs;
          for (const n of [it.startMs - 1, it.endMs]) {
            if (n < first || n >= last) continue;
            const nb = resolve(n);
            ok(nb.item.type !== "silence" || nb.status === "no-legal-audio", "two silences in a row: gap over the bound");
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
