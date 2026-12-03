// Feature: ai-dj-tts, Property 18: Outputs, staged audio, license rows and report agree
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 18: staged audio, license rows, deletions and report counts agree", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        const { out } = await runCase(c);
        const planIds = new Set(c.input.plan.map((p) => p.segmentId));
        const produced = out.manifest.segments.filter((r) => planIds.has(r.segmentId));
        const audioFiles = produced.map((r) => r.assetFile).filter((f) => f !== "");
        const staged = out.stagedAudio.map((a) => a.file);
        ok(staged.length === audioFiles.length && staged.every((f) => audioFiles.includes(f)), "staged files differ from produced asset files");

        for (const file of staged) {
          const licenseRows = out.licenses.assets.filter((r) => r.file === file);
          ok(licenseRows.length === 1, () => `${file}: ${licenseRows.length} license rows`);
          const lr = licenseRows[0]!;
          const row = produced.find((r) => r.assetFile === file)!;
          const persona = c.personas.find((p) => p.personaId === row.personaId)!;
          const voiceId = persona.voices[c.ttsName as "piper" | "cloudflare"]!;
          const voice = c.input.voices.voices.find((v) => v.provider === c.ttsName && v.voiceId === voiceId)!;
          ok(lr.kind === "dj" && lr.license === "generated" && lr.allowed === true, () => `${file}: bad license row`);
          ok(lr.generator === `${c.ttsName}:${voiceId}`, () => `${file}: generator ${lr.generator}`);
          ok(lr.sourceUrl === voice.licenseUrl, () => `${file}: sourceUrl ${lr.sourceUrl}`);
        }

        for (const e of out.report.segments) {
          if (e.tts !== "failed" || e.outcome !== "written") continue;
          const row = produced.find((r) => r.segmentId === e.segmentId)!;
          ok(row.assetFile === "", () => `${e.segmentId}: failed TTS but has audio`);
          ok(e.codes.some((x) => x.code.startsWith("tts-")), () => `${e.segmentId}: no tts code`);
        }

        for (const old of c.input.existing.segments.filter((r) => planIds.has(r.segmentId) && r.assetFile)) {
          const now = produced.find((r) => r.segmentId === old.segmentId);
          if (now && now.assetFile === old.assetFile) continue;
          ok(out.filesToDelete.includes(old.assetFile), () => `${old.assetFile}: not deleted`);
          ok(!out.licenses.assets.some((r) => r.file === old.assetFile), () => `${old.assetFile}: license row kept`);
        }

        const e = out.report.segments;
        const counts = {
          withAudio: e.filter((x) => x.outcome === "written" && x.tts === "audio").length,
          textOnly: e.filter((x) => x.outcome === "written" && x.tts !== "audio").length,
          omitted: e.filter((x) => x.outcome === "omitted").length,
          failures: e.filter((x) => x.tts === "failed" || x.validation === "fallback").length,
        };
        ok(JSON.stringify(out.report.counts) === JSON.stringify(counts), () => `counts ${JSON.stringify(out.report.counts)} vs ${JSON.stringify(counts)}`);
        ok(counts.withAudio === staged.length, "withAudio differs from staged files");
        ok(counts.withAudio + counts.textOnly === produced.length, "written count differs from produced rows");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
