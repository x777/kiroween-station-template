// station-template task 9.16 (Req 6.1, 6.3, 6.4, 6.5, 7.4, 14.6, 15.3): the Segment_Plan and the Segment_Generator on a
// station's own segment kinds. A `lines` kind reads owner-verified lines as written, or inside the persona's {line}
// template, without an LLM call; a line that cannot air is omitted and recorded in the generation report.
import { describe, expect, it } from "vitest";
import { PERSONA_FILES, committedContent, personaFileJson } from "../../test/dj-content";
import { LEGACY_STATION_CONFIG } from "../../test/legacy-station";
import type { SegmentTypeConfig, StationLine, StationLinesFile } from "../config/schema";
import { indexManifest } from "../licenses/index-manifest";
import type { BlockConfig, BlockDefinition } from "../scheduler/types";
import { buildCopyPrompt, purposeOf, renderPrompt } from "./copy-prompt";
import { labelOf, lineCopy, runGeneration } from "./generate";
import { parsePersona } from "./persona";
import { buildSegmentPlan, PLAN_COUNTS } from "./segment-plan";
import { testRules } from "./testing/arbitraries";
import { FakeLlm, FakeTts, VirtualClock } from "./testing/fake-providers";
import type { Persona, StationPlanItem } from "./types";

const LINES = "dj/lines/tips.json";
const LLM: SegmentTypeConfig[] = [
  { kind: "intro", source: "llm", placement: { atBlockStart: true, betweenTracks: true } },
  { kind: "station-ident", source: "llm", placement: { betweenTracks: true } },
];
const TIP: SegmentTypeConfig = { kind: "tip", source: "lines", linesFile: LINES, placement: { blocks: ["morning", "noon"], betweenTracks: true } };

const block = (blockId: string, start: string, personaId: string): BlockDefinition => ({
  blockId,
  personaId,
  start,
  beds: [],
  playlistRules: { allowDjSlots: true },
  segmentKinds: ["intro", "station-ident", "tip"],
});
/** The day host runs two blocks, the night host one. */
const GRID: BlockConfig = { blocks: [block("morning", "06:00", "day-host"), block("noon", "12:00", "day-host"), block("night", "20:00", "night-host")] };

const persona = (personaId: string, blockId: string, extra: Partial<Persona> = {}): Persona => ({
  ...(committedContent().personas[0] as Persona),
  personaId,
  blockId,
  ...extra,
});
const PERSONAS = [persona("day-host", "morning"), persona("night-host", "night")];

/** 24 words: 9600 ms, inside the 8000 to 45000 ms bounds. */
const FACT = "Open the panel on the left, write down what you want to build, and let the plan come together one small step at a time.";
const verified = (id: string, text: string): StationLine => ({ id, text, verifiedBy: "owner", verifiedOn: "2026-12-01" });

const planWith = (file: StationLinesFile, over: { personas?: Persona[]; types?: SegmentTypeConfig[] } = {}): StationPlanItem[] =>
  buildSegmentPlan({
    personas: over.personas ?? PERSONAS,
    blockConfig: GRID,
    playlist: { entries: [] },
    licenses: indexManifest({ version: 1, assets: [] }),
    seed: "kinds",
    segmentTypes: over.types ?? [...LLM, TIP],
    lines: new Map([[LINES, file]]),
  });

async function generate(plan: readonly StationPlanItem[], personas: Persona[] = PERSONAS) {
  const clock = new VirtualClock();
  const llm = new FakeLlm("ollama", false, ["valid"], clock);
  const out = await runGeneration(
    { plan, personas, rules: testRules(), voices: { voices: [] }, existing: { segments: [] }, licenses: { version: 1, assets: [] }, today: "2026-12-01", seed: "kinds" },
    { llm, tts: new FakeTts("mock", [{ kind: "text-only" }]), now: clock.now, sleep: clock.sleep, log: () => {} },
  );
  return { out, llm };
}

describe("buildSegmentPlan with the station's segment types", () => {
  it("plans the legacy station exactly as the base pipeline does", () => {
    const { personas, blockConfig, playlist, licenses } = committedContent();
    for (const seed of ["godwoken", "a", "b"]) {
      const base = buildSegmentPlan({ personas, blockConfig, playlist, licenses, seed });
      expect(buildSegmentPlan({ personas, blockConfig, playlist, licenses, seed, segmentTypes: LEGACY_STATION_CONFIG.segmentTypes })).toEqual(base);
    }
  });

  it("plans nothing from a file of drafts, nor from a line with only half of its verification", () => {
    const drafts: StationLinesFile = { lines: [{ id: "a", text: FACT }, { id: "b", text: FACT, verifiedBy: "owner" }, { id: "c", text: FACT, verifiedOn: "2026-12-01" }] };
    const plan = planWith(drafts);
    expect(plan.filter((i) => i.kind === "tip")).toEqual([]);
    expect(plan.length).toBeGreaterThan(0);
  });

  it("plans each verified line for every block that airs the kind, with unique segment ids", () => {
    const plan = planWith({ lines: [verified("a", FACT), { id: "draft", text: FACT }, verified("b", FACT)] });
    expect(plan.filter((i) => i.kind === "tip").map((i) => [i.segmentId, i.blockId, i.line?.id])).toEqual([
      ["day-host-tip-01", "morning", "a"],
      ["day-host-tip-02", "morning", "b"],
      ["day-host-tip-03", "noon", "a"],
      ["day-host-tip-04", "noon", "b"],
    ]);
    expect(new Set(plan.map((i) => i.segmentId)).size).toBe(plan.length);
  });

  it("plans only declared kinds, for every block a host runs", () => {
    const plan = planWith({ lines: [] });
    expect(new Set(plan.map((i) => i.kind))).toEqual(new Set(["intro", "station-ident"]));
    for (const blockId of ["morning", "noon", "night"]) {
      expect(plan.filter((i) => i.blockId === blockId && i.kind === "intro"), blockId).toHaveLength(PLAN_COUNTS.intro);
    }
  });

  it("keeps the base items as they are when the station adds a kind", () => {
    const base = planWith({ lines: [] }, { types: LLM });
    const shoutOut: SegmentTypeConfig = { kind: "tip", source: "llm", placement: { betweenTracks: true } };
    for (const types of [[...LLM, TIP], [...LLM, shoutOut]]) {
      expect(planWith({ lines: [verified("a", FACT)] }, { types }).filter((i) => i.kind !== "tip")).toEqual(base);
    }
  });
});

describe("runGeneration on lines kinds", () => {
  const tipsOf = (plan: StationPlanItem[]) => plan.filter((i) => i.kind === "tip" && i.blockId === "morning");

  it("reads a verified line verbatim and never calls the LLM", async () => {
    const { out, llm } = await generate(tipsOf(planWith({ lines: [verified("a", FACT)] })));
    expect(llm.calls).toHaveLength(0);
    expect(out.manifest.segments).toEqual([
      expect.objectContaining({ segmentId: "day-host-tip-01", kind: "tip", text: FACT, blockId: "morning", generator: { llm: "lines", tts: "none" } }),
    ]);
    expect(out.scripts[0]).toMatchObject({ provider: "lines", line: { id: "a", linesFile: LINES } });
    expect(out.report.segments[0]).toMatchObject({ llm: "lines", validation: "accepted", outcome: "written", codes: [] });
  });

  it("wraps the line verbatim in the persona's {line} template", async () => {
    const personas = [persona("day-host", "morning", { lineTemplates: { tip: ["Here is one from the notebook. {line} Back to the music."] } })];
    const text = `${FACT} It costs $& or $1.`;
    const { out } = await generate(tipsOf(planWith({ lines: [verified("a", text)] }, { personas })), personas);
    expect(out.manifest.segments.map((s) => s.text)).toEqual([`Here is one from the notebook. ${text} Back to the music.`]);
  });

  it("omits an over-long line and a line the Copy_Validator rejects, and records why", async () => {
    const long = Array.from({ length: PERSONAS[0]!.maxWords + 1 }, () => "word").join(" ");
    const { out, llm } = await generate(tipsOf(planWith({ lines: [verified("long", long), verified("link", `${FACT} See https://example.org/docs for more.`), verified("short", "Too short."), verified("ok", FACT)] })));
    expect(llm.calls).toHaveLength(0);
    expect(out.manifest.segments.map((s) => s.segmentId)).toEqual(["day-host-tip-04"]);
    expect(out.report.segments.map((e) => [e.segmentId, e.validation, e.outcome, e.codes[0]?.code])).toEqual([
      ["day-host-tip-01", "rejected", "omitted", "too-long"],
      ["day-host-tip-02", "rejected", "omitted", "disallowed-format"],
      ["day-host-tip-03", "accepted", "omitted", "out-of-bounds"],
      ["day-host-tip-04", "accepted", "written", undefined],
    ]);
  });
});

describe("station kinds in the prompt, the labels and the persona file", () => {
  it("gives a kind the core does not know a purpose and a label from its name", () => {
    expect(purposeOf("shout-out")).toBe("Deliver the station's shout out segment, then lead back into the music.");
    expect(purposeOf("constructor")).toContain("constructor");
    expect([labelOf("hand-off"), labelOf("history-note")]).toEqual(["Hand-off", "History note"]);
    const item = { segmentId: "x", personaId: "day-host", blockId: "morning", kind: "shout-out", index: 1, allowedMentions: [], fallbackIndex: 0, styleRuleIndexes: [] };
    expect(renderPrompt(buildCopyPrompt(item, PERSONAS[0]!, testRules(), 60)).user).toContain(`Segment kind: shout-out. ${purposeOf("shout-out")}`);
  });

  it("parses lineTemplates, and names a template without exactly one {line}", () => {
    const json = personaFileJson(PERSONA_FILES[0]!);
    const ok = parsePersona("x.json", { ...json, lineTemplates: { tip: ["A tip: {line}"] } }, []);
    expect(ok.ok && ok.persona.lineTemplates).toEqual({ tip: ["A tip: {line}"] });
    const bad = parsePersona("x.json", { ...json, lineTemplates: { tip: ["A tip.", "{line} {line}"], note: [] } }, []);
    expect(!bad.ok && bad.errors.map((e) => [e.field, e.code])).toEqual([
      ["lineTemplates.tip[0]", "invalid-template"],
      ["lineTemplates.tip[1]", "invalid-template"],
      ["lineTemplates.note", "wrong-type"],
    ]);
  });

  it("renders a line without a template as written", () => {
    expect(lineCopy({ id: "a", linesFile: LINES, text: FACT })).toBe(FACT);
  });
});
