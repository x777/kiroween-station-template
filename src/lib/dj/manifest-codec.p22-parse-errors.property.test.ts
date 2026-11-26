// Feature: ai-dj-tts, Property 22: Manifest parse errors locate the bad field
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { SegmentManifestParseError, parseDjSegmentManifest } from "./manifest-codec";
import { arbDjManifest } from "./testing/manifest-arbitraries";

const REQUIRED = ["segmentId", "personaId", "kind", "assetFile", "text", "durationMs", "blockId"] as const;
const FIELDS = [...REQUIRED, "mentions", "generator"] as const;
const WRONG: Record<(typeof FIELDS)[number], unknown[]> = {
  segmentId: [1, null, [], {}],
  personaId: [false, 2],
  kind: [3, null],
  assetFile: [{}, 4],
  text: [[], 5],
  durationMs: ["9000", 0, -1, 1.5, null],
  blockId: ["noon", 1, null],
  mentions: ["a", [1], {}],
  generator: ["mock", { llm: "x", tts: "none" }, { llm: "mock" }, []],
};

const arbCase = arbDjManifest
  .filter((m) => m.segments.length > 0)
  .chain((m) =>
    fc.record({
      m: fc.constant(m),
      row: fc.integer({ min: 0, max: m.segments.length - 1 }),
      change: fc.oneof(
        fc.constantFrom(...REQUIRED).map((field) => ({ field, remove: true, value: undefined as unknown })),
        fc.constantFrom(...FIELDS).chain((field) => fc.constantFrom(...WRONG[field]).map((value) => ({ field, remove: false, value }))),
      ),
    }),
  );

describe("Segment_Manifest_Codec", () => {
  it("Property 22: a wrong or missing field throws an error with its row index and field", () => {
    fc.assert(
      fc.property(arbCase, ({ m, row, change }) => {
        const doc = structuredClone(m) as unknown as { segments: Record<string, unknown>[] };
        if (change.remove) delete doc.segments[row]![change.field];
        else doc.segments[row]![change.field] = change.value;
        try {
          parseDjSegmentManifest(JSON.stringify(doc));
        } catch (e) {
          ok(e instanceof SegmentManifestParseError, "wrong error type");
          ok(e.rowIndex === row && e.field === change.field, () => `got ${e.rowIndex}.${e.field}, want ${row}.${change.field}`);
          ok(e.message.includes(`segments[${row}].${change.field}`), "message does not name the field");
          return;
        }
        throw new Error(`accepted ${JSON.stringify(change)}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
