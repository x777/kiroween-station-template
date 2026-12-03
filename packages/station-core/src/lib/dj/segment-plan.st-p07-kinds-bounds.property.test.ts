// Feature: station-template, Property 7: Station segment kinds stay in bounds
// For all configs that declare station segment kinds with lines, every DJ item placed in a Schedule is of a kind
// declared for its block (and only where that kind's placement allows) and has a measured duration between 8000 ms and
// 45000 ms inclusive. The case runs the whole path: lines files of verified lines and drafts, the Segment_Plan, the
// Segment_Generator on offline providers and the scheduler, with stray rows (undeclared kinds, wrong blocks, durations
// out of bounds) added to the manifest. Validates: Requirements 6.1, 6.2, 6.5.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { committedContent } from "../../test/dj-content";
import { blockGridOf } from "../config/block-grid";
import type { SegmentTypeConfig, StationLine, StationLinesFile } from "../config/schema";
import { STATION_KINDS } from "../config/testing/arbitraries";
import { indexManifest } from "../licenses/index-manifest";
import { buildSchedule } from "../scheduler/build-schedule";
import { arbGridCase, type GridCase } from "../scheduler/testing/grid-arbitraries";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import type { ScheduleItem, SegmentRow } from "../scheduler/types";
import { runGeneration } from "./generate";
import { buildSegmentPlan } from "./segment-plan";
import { testRules } from "./testing/arbitraries";
import { FakeLlm, FakeTts, VirtualClock } from "./testing/fake-providers";
import type { Persona } from "./types";

const BASE_PERSONA = committedContent().personas[0]!;
const DRAFT = "draft";

/** Lines of 1 to 130 words, so some are too short and some too long to air; a third of them are drafts. */
const arbLine = fc.record({ words: fc.oneof(fc.integer({ min: 20, max: 60 }), fc.integer({ min: 1, max: 130 })), status: fc.constantFrom("verified", "verified", "half", DRAFT) });
const lineOf = (kind: string, i: number, l: { words: number; status: string }): StationLine => ({
  id: `${kind}-${i}`,
  text: `${l.status === "verified" ? "Checked" : "Unchecked"} ${Array.from({ length: l.words - 1 }, () => "lantern").join(" ")}`.trim(),
  ...(l.status === "verified" || l.status === "half" ? { verifiedBy: "owner" } : {}),
  ...(l.status === "verified" ? { verifiedOn: "2026-12-01" } : {}),
});

const arbStray = fc.record({ block: fc.nat(), kind: fc.constantFrom(...STATION_KINDS, "jingle", "hand-off", "intro"), durationMs: fc.integer({ min: 2_000, max: 60_000 }) });

const arbCase = fc
  .record({
    grid: arbGridCase.filter((c) => c.config.segmentTypes.some((t) => t.source === "lines")),
    lines: fc.array(fc.array(arbLine, { maxLength: 4 }), { minLength: STATION_KINDS.length, maxLength: STATION_KINDS.length }),
    template: fc.boolean(),
    stray: fc.array(arbStray, { maxLength: 6 }),
    seed: fc.string({ maxLength: 8 }),
  })
  .map((g) => {
    const files = new Map<string, StationLinesFile>();
    for (const t of g.grid.config.segmentTypes) {
      if (t.source !== "lines" || t.linesFile === undefined) continue;
      const specs = g.lines[(STATION_KINDS as readonly string[]).indexOf(t.kind)] ?? [];
      files.set(t.linesFile, { lines: specs.map((l, i) => lineOf(t.kind, i, l)) });
    }
    return { ...g, files };
  });

const personasOf = (c: GridCase, template: boolean): Persona[] =>
  c.config.personas.map((p) => ({
    ...BASE_PERSONA,
    personaId: p.id,
    blockId: c.config.blocks.find((b) => b.personaId === p.id)?.id ?? "",
    maxWords: p.promptStyle.maxWords,
    ...(template ? { lineTemplates: Object.fromEntries(STATION_KINDS.map((k) => [k, ["A note from the desk. {line}"]])) } : {}),
  }));

/** Whether a DJ item at `i` stands where its segment type allows, read from the config alone. */
function placedLegally(c: GridCase, items: readonly ScheduleItem[], i: number, type: SegmentTypeConfig): boolean {
  const item = items[i]!;
  const block = c.config.blocks.find((b) => b.id === item.blockId)!;
  if (!block.segmentKinds.includes(type.kind)) return false;
  if (type.placement.blocks && !type.placement.blocks.includes(block.id)) return false;
  const prev = items[i - 1];
  const opensBlock = prev === undefined || prev.blockId !== item.blockId;
  const betweenTracks = (prev?.type ?? c.inputs.carryOverItem?.type) === "music" && items[i + 1]?.type === "music";
  return (opensBlock && type.placement.atBlockStart === true) || (betweenTracks && type.placement.betweenTracks === true && type.kind !== "hand-off");
}

describe("station segment kinds", () => {
  it("Property 7: every scheduled DJ item is of a declared kind, where its placement allows, for 8000 to 45000 ms", async () => {
    let airedLines = 0;
    await fc.assert(
      fc.asyncProperty(arbCase, async ({ grid: c, files, template, stray, seed }) => {
        const { config, inputs } = c;
        const { segmentTypes } = blockGridOf(config);
        const blockConfig = { ...inputs.blockConfig, segmentTypes };
        const personas = personasOf(c, template);
        const plan = buildSegmentPlan({ personas, blockConfig, playlist: inputs.playlist, licenses: indexManifest(inputs.manifest), seed, segmentTypes: config.segmentTypes, lines: files });
        const declared = new Set(config.segmentTypes.map((t) => t.kind));
        for (const item of plan) {
          ok(declared.has(item.kind), () => `${item.segmentId}: planned an undeclared kind`);
          ok(!item.line || item.line.text.startsWith("Checked"), () => `${item.segmentId}: planned a draft`);
        }
        ok(new Set(plan.map((p) => p.segmentId)).size === plan.length, "segment ids are not unique");

        const clock = new VirtualClock();
        const out = await runGeneration(
          { plan, personas, rules: testRules(), voices: { voices: [] }, existing: { segments: [] }, licenses: inputs.manifest, today: "2026-12-01", seed },
          { llm: new FakeLlm("mock", false, ["valid"], clock), tts: new FakeTts("mock", [{ kind: "text-only" }]), now: clock.now, sleep: clock.sleep, log: () => {} },
        );
        const strays = stray.map((s, i): SegmentRow => {
          const block = config.blocks[s.block % config.blocks.length]!;
          return { segmentId: `stray-${i}`, personaId: block.personaId, kind: s.kind, assetFile: "", text: "A stray row.", durationMs: s.durationMs, blockId: block.id };
        });
        const segments: SegmentRow[] = [...out.manifest.segments, ...inputs.segments.segments, ...strays];
        const { items } = buildSchedule({ ...inputs, segments: { segments }, blockConfig }).schedule;

        const musicSince = new Map<string, number>();
        items.forEach((item, i) => {
          if (item.type === "music") for (const [kind, n] of musicSince) musicSince.set(kind, n + 1);
          if (item.type !== "dj") return;
          const row = segments.find((s) => s.segmentId === item.segmentId)!;
          ok(Number.isInteger(item.durationMs) && item.durationMs >= 8_000 && item.durationMs <= 45_000, () => `${item.segmentId}: lasts ${item.durationMs} ms`);
          const type = config.segmentTypes.find((t) => t.kind === row.kind);
          ok(type !== undefined, () => `${item.segmentId}: ${row.kind} is not declared`);
          ok(placedLegally(c, items, i, type!), () => `${item.segmentId}: ${row.kind} may not air at item ${i} of block ${item.blockId}`);
          const gap = musicSince.get(row.kind);
          ok(gap === undefined || gap >= (type!.placement.minTrackGap ?? 0), () => `${item.segmentId}: only ${gap} tracks since the last ${row.kind}`);
          musicSince.set(row.kind, 0);
          if (plan.some((p) => p.segmentId === item.segmentId && p.line)) airedLines++;
        });
      }),
      { numRuns: NUM_RUNS },
    );
    // The cases reach the air: an engine that dropped every lines segment would pass the checks above.
    expect(airedLines).toBeGreaterThan(0);
  }, 60_000);
});
