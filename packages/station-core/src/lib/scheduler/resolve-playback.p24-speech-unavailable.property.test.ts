// Feature: ai-dj-tts, Property 24: A failed speech fallback is replaced by a legal fallback
import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { buildSchedule } from "./build-schedule";
import { resolvePlayback } from "./resolve-playback";
import { arbScheduleInputs, arbUnavailableSet } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";
import { markUnavailable, speechUnavailableKey } from "./unavailable";

const arbCase = arbScheduleInputs.chain(({ inputs }) => {
  const { schedule } = buildSchedule(inputs);
  const dj = schedule.items.filter((it) => it.type === "dj");
  return fc.record({
    inputs: fc.constant(inputs),
    schedule: fc.constant(schedule),
    // Times inside DJ slots when there are any, else anywhere.
    t: dj.length
      ? fc.constantFrom(...dj).chain((it) => fc.integer({ min: it.startMs, max: it.endMs - 1 }))
      : fc.integer({ min: schedule.items[0]!.startMs, max: schedule.items[schedule.items.length - 1]!.endMs - 1 }),
    unavailable: arbUnavailableSet(schedule),
    withContext: fc.boolean(),
  });
});

describe("resolvePlayback", () => {
  it("Property 24: with speech:<id> unavailable, a speech-fallback slot resolves to something else and never throws", () => {
    fc.assert(
      fc.property(arbCase, ({ inputs, schedule, t, unavailable, withContext }) => {
        const ctx = withContext ? { licenses: indexManifest(inputs.manifest), blockConfig: inputs.blockConfig } : undefined;
        const first = resolvePlayback(schedule, t, unavailable, ctx);
        if (first.status !== "speech-fallback") return;
        const again = resolvePlayback(schedule, t, markUnavailable(unavailable, speechUnavailableKey(first.item.id)), ctx);
        ok(again.status !== "speech-fallback", "speech-fallback returned after speech failed");
        ok(again.item.startMs <= t && t < again.item.endMs, "replacement does not cover the time");
        ok(again.item.startMs >= first.item.startMs && again.item.endMs <= first.item.endMs, "replacement leaves the DJ slot");
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
