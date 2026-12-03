// Feature: generated-music, Property 8: Every catalog track gets exactly one intro from its block's host
import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { buildContentRules } from "./content-rules";
import { buildCopyPrompt, renderPrompt } from "./copy-prompt";
import { buildSegmentPlan, type IntroTrack } from "./segment-plan";
import { BLOCK_IDS, arbBlockConfig, arbCatalogCase, arbPersonaPair } from "./testing/arbitraries";

const arbCase = fc.record({ c: arbCatalogCase, blockConfig: arbBlockConfig, personas: arbPersonaPair, seed: fc.string({ maxLength: 6 }) }).chain((g) =>
  fc
    .array(
      fc.record({ fileIndex: fc.nat(20), blockId: fc.constantFrom(...BLOCK_IDS), mood: fc.constantFrom("warm and easy", "calm and a little uncanny"), tempoBpm: fc.integer({ min: 55, max: 100 }) }),
      { maxLength: 8 },
    )
    .map((picks) => {
      const files = [...new Set([...g.c.tracks.map((t) => t.file), "public/audio/music/not-listed.mp3"])];
      const tracks: IntroTrack[] = files.length
        ? picks.map((p, i) => ({ trackId: `gen-${p.blockId}-${String(i + 1).padStart(2, "0")}`, file: files[p.fileIndex % files.length]!, blockId: p.blockId, title: "", mood: p.mood, tempoBpm: p.tempoBpm, instruments: ["piano", "cello"] }))
        : [];
      return { ...g, tracks };
    }),
);

describe("Segment_Plan with generated tracks", () => {
  it("Property 8: one intro per approved catalog track, by the block's host, naming only that track; generic items unchanged", () => {
    let intros = 0;
    fc.assert(
      fc.property(arbCase, ({ c, blockConfig, personas, seed, tracks }) => {
        const licenses = indexManifest({ version: 1, assets: c.assets });
        const base = buildSegmentPlan({ personas, blockConfig, playlist: c.playlist, licenses, seed });
        const plan = buildSegmentPlan({ personas, blockConfig, playlist: c.playlist, licenses, seed, tracks });
        ok(JSON.stringify(plan.slice(0, base.length)) === JSON.stringify(base), "generic items changed");
        const personaOf = (blockId: string) => {
          const id = blockConfig.blocks.find((b) => b.blockId === blockId)?.personaId;
          return personas.find((p) => p.personaId === id && p.blockId === blockId);
        };
        // Oracle: approved CC0 music row with a title, in the playlist of that block.
        const legal = (file: string, blockId: string) => {
          const row = c.assets.find((r) => r.file === file);
          const inBlock = c.playlist.entries.some((e) => e.file === file && e.blockId === blockId);
          return row && row.kind === "music" && row.license === "CC0-1.0" && row.allowed === true && row.title.trim() !== "" && inBlock ? row : undefined;
        };
        const firstPerFile = new Map<string, IntroTrack>();
        for (const t of [...tracks].sort((a, b) => (a.trackId < b.trackId ? -1 : 1))) {
          if (!firstPerFile.has(t.file) && legal(t.file, t.blockId) && personaOf(t.blockId)) firstPerFile.set(t.file, t);
        }
        const extra = plan.slice(base.length);
        ok(extra.length === firstPerFile.size, () => `${extra.length} intros for ${firstPerFile.size} eligible tracks`);
        for (const item of extra) {
          intros++;
          const t = firstPerFile.get(item.trackFile ?? "");
          ok(t !== undefined, () => `${item.segmentId}: intro for an ineligible track`);
          const row = legal(t!.file, t!.blockId)!;
          ok(item.kind === "intro" && item.blockId === t!.blockId && item.personaId === personaOf(t!.blockId)!.personaId, () => `${item.segmentId}: wrong kind, block or host`);
          ok(item.allowedMentions.includes(row.title) && item.allowedMentions.every((m) => m === row.title || m === row.artist), () => `${item.segmentId}: mentions ${item.allowedMentions}`);
          ok(item.trackNote !== undefined && item.trackNote.includes(t!.mood), () => `${item.segmentId}: note lacks the mood`);
          const prompt = buildCopyPrompt(item, personaOf(t!.blockId)!, buildContentRules("Be kind.", { terms: [], patterns: [] }), 40);
          ok(renderPrompt(prompt).user.includes(item.trackNote!), () => `${item.segmentId}: prompt lacks the track note`);
        }
        ok(new Set(plan.map((p) => p.segmentId)).size === plan.length, "duplicate segment ids");
      }),
      { numRuns: NUM_RUNS },
    );
    ok(intros > 0, "no run planned a track intro");
  });
});
