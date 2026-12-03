// Feature: generated-music, Property 4: Only measured audio inside the bounds is ever written
import fc from "fast-check";
import { describe, it } from "vitest";
import { measureAudioDurationMs } from "@station/core/lib/dj/audio-duration";
import { testRules } from "@station/core/lib/dj/testing/arbitraries";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { planTracks, templateBrief } from "./brief";
import { EMPTY_CATALOG } from "./catalog";
import { MUSIC_MAX_MS, MUSIC_MIN_MS } from "./constants";
import { renderTracks } from "./generate";
import { ScriptedMusic, arbRenderBehavior } from "./testing/fakes";

const signal = new AbortController().signal;

describe("renderTracks", () => {
  it("Property 4: written tracks are measured, inside the bounds and staged exactly once; failures write nothing", async () => {
    let written = 0;
    let skipped = 0;
    await fc.assert(
      fc.asyncProperty(fc.record({ evening: fc.nat(4), "late-night": fc.nat(3) }), fc.array(arbRenderBehavior, { minLength: 1, maxLength: 8 }), async (counts, behaviors) => {
        const slots = planTracks(counts, "seed");
        const ctx = { rules: testRules(), reservedNames: [], usedTitles: new Set<string>() };
        const briefs = slots.map((s) => templateBrief(s, ctx));
        const music = new ScriptedMusic(behaviors);
        const out = await renderTracks(
          { slots, briefs, durationSec: 90, licenses: { version: 1, assets: [] }, playlist: { entries: [] }, catalog: EMPTY_CATALOG, today: "2026-12-02", seed: "seed", replacePlaceholders: false },
          { music, llmName: "mock", log: () => {} },
          signal,
        );
        ok(music.calls.length === slots.length, "one render per slot");
        const stagedFiles = out.staged.map((s) => s.file);
        ok(new Set(stagedFiles).size === stagedFiles.length, "a file was staged twice");
        ok(stagedFiles.join() === out.produced.map((t) => t.file).join(), "staged files differ from produced tracks");
        for (const s of out.staged) {
          const t = out.produced.find((p) => p.file === s.file)!;
          const ms = measureAudioDurationMs(s.bytes);
          ok(ms !== undefined && ms === t.durationMs, () => `${t.file}: ${t.durationMs} vs measured ${ms}`);
          ok(t.durationMs >= MUSIC_MIN_MS && t.durationMs <= MUSIC_MAX_MS, () => `${t.file}: ${t.durationMs} ms out of bounds`);
          ok(t.file.endsWith(".wav"), "extension must follow the sniffed format");
        }
        out.report.tracks.forEach((e, i) => {
          const b = behaviors[i % behaviors.length]!;
          const inBounds = b.kind === "wav" && b.ms >= MUSIC_MIN_MS && b.ms <= MUSIC_MAX_MS;
          ok((e.render === "written") === inBounds, () => `${e.trackId}: ${e.render} for ${JSON.stringify(b)}`);
          if (inBounds) written++;
          else skipped++;
        });
        ok(out.report.counts.written + out.report.counts.failed === slots.length, "report counts do not add up");
      }),
      { numRuns: NUM_RUNS },
    );
    ok(written > 0 && skipped > 0, "both outcomes must be exercised");
  }, 60_000);
});
