// Feature: station-template, Property 9: Procedural recipes are deterministic and bounded
// For all presets, seeds and requested durations, buildRecipe returns an identical ProceduralRecipe on repeat, its totalMs
// equals the requested duration for loop presets, every event lies inside [0, totalMs] with its release, every gain is in
// [0, 1] and every frequency is audible. Validates: Requirements 10.2, 10.6.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ProceduralPreset, ProceduralVoice, TuneFile } from "../config/schema";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { buildRecipe, type RecipeInput } from "./build-recipe";

const arbVoice = fc.constantFrom<ProceduralVoice>("organ", "parlor-piano", "chime", "lofi-keys", "soft-synth");
const arbMidi = fc.integer({ min: 0, max: 127 });
const arbLevel = fc.double({ min: 0.05, max: 1, noNaN: true });
const arbBpm = fc.integer({ min: 40, max: 180 });
const arbChord = fc.array(arbMidi, { minLength: 1, maxLength: 5 });
const arbBeats = fc.constantFrom(0.25, 0.5, 1, 1.5, 2, 3);

const arbTune: fc.Arbitrary<TuneFile> = fc.record({
  id: fc.constant("tune"),
  title: fc.constant("Tune"),
  firstPublished: fc.constant(1700),
  source: fc.constant("A hymnal"),
  referenceUrl: fc.constant("https://example.org/tune"),
  melody: fc.array(fc.tuple(fc.option(arbMidi, { nil: null }), arbBeats), { minLength: 1, maxLength: 20 }),
  harmony: fc.array(fc.record({ atBeat: fc.integer({ min: 0, max: 30 }), midi: arbChord }), { maxLength: 8 }),
});

const arbInput: fc.Arbitrary<RecipeInput> = fc.oneof(
  fc.record(
    {
      preset: fc.record({ id: fc.constant("loop"), style: fc.constant("loop" as const), chords: fc.array(arbChord, { minLength: 1, maxLength: 4 }), beatsPerChord: fc.integer({ min: 1, max: 8 }), bpm: arbBpm, durationMs: fc.integer({ min: 1000, max: 60_000 }), voice: arbVoice, level: arbLevel }),
      seed: fc.nat(),
      durationMs: fc.integer({ min: 1000, max: 60_000 }),
    },
    { requiredKeys: ["preset"] },
  ),
  fc.record(
    { preset: fc.record({ id: fc.constant("tune"), style: fc.constant("tune" as const), tuneFile: fc.constant("t.json"), voice: arbVoice, bpm: arbBpm, level: arbLevel }), tune: arbTune, seed: fc.nat() },
    { requiredKeys: ["preset", "tune"] },
  ),
  fc.record(
    { preset: fc.record({ id: fc.constant("stinger"), style: fc.constant("stinger" as const), notes: fc.array(arbMidi, { minLength: 1, maxLength: 4 }), noteMs: fc.integer({ min: 50, max: 1000 }), voice: arbVoice, level: arbLevel }), seed: fc.nat() },
    { requiredKeys: ["preset"] },
  ),
);

describe("buildRecipe", () => {
  it("Property 9: recipes are deterministic, exact in length and bounded", () => {
    let sounding = 0;
    fc.assert(
      fc.property(arbInput, (input) => {
        const recipe = buildRecipe(input);
        ok(JSON.stringify(buildRecipe(structuredClone(input))) === JSON.stringify(recipe), "a repeat differs");
        ok(Number.isInteger(recipe.totalMs) && recipe.totalMs >= 0, () => `totalMs is ${recipe.totalMs}`);
        if (input.preset.style === "loop") ok(recipe.totalMs === (input.durationMs ?? input.preset.durationMs), "a loop misses its duration");
        ok(recipe.master.gain >= 0 && recipe.master.gain <= 1, "master gain out of range");
        recipe.events.forEach((e, i) => {
          ok(e.startMs >= 0 && e.durationMs > 0, () => `event ${i}: starts at ${e.startMs} for ${e.durationMs} ms`);
          ok(e.startMs + e.durationMs + e.gain.releaseMs <= recipe.totalMs, () => `event ${i} outlasts the recipe`);
          ok(i === 0 || recipe.events[i - 1]!.startMs <= e.startMs, "events are not sorted");
          ok(e.gain.peak >= 0 && e.gain.peak <= 1 && e.gain.sustain >= 0 && e.gain.sustain <= 1, () => `event ${i}: gain ${e.gain.peak}`);
          ok(e.frequencyHz >= 20 && e.frequencyHz <= 20_000, () => `event ${i}: ${e.frequencyHz} Hz`);
        });
        sounding += recipe.events.length > 0 ? 1 : 0;
      }),
      { numRuns: NUM_RUNS },
    );
    // Most cases make a sound: an empty recipe passes every check above.
    expect(sounding).toBeGreaterThan(NUM_RUNS / 2);
  });
});

describe("the voices", () => {
  it("end a stinger with its last release", () => {
    const stinger = (voice: ProceduralVoice, notes: number[], noteMs: number): ProceduralPreset => ({ id: "s", style: "stinger", notes, noteMs, voice, level: 0.4 });
    expect(buildRecipe({ preset: stinger("chime", [79, 74, 67], 600) }).totalMs).toBe(3400);
    expect(buildRecipe({ preset: stinger("soft-synth", [72, 79], 180) }).totalMs).toBe(1400);
  });

  it("need the tune file of a tune preset", () => {
    expect(() => buildRecipe({ preset: { id: "x", style: "tune", tuneFile: "music/procedural/x.json", voice: "organ", bpm: 60, level: 0.4 } })).toThrow("procedural:x needs its tune file music/procedural/x.json");
  });
});
