// Feature: ai-dj-tts, Property 21: Segment manifest round trip
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { parseDjSegmentManifest, serializeDjSegmentManifest } from "./manifest-codec";
import { arbDjManifest } from "./testing/manifest-arbitraries";

describe("Segment_Manifest_Codec", () => {
  it("Property 21: parse(serialize(m)) equals m with rows sorted by segmentId", () => {
    fc.assert(
      fc.property(arbDjManifest, (m) => {
        const sorted = { segments: [...m.segments].sort((a, b) => (a.segmentId < b.segmentId ? -1 : a.segmentId > b.segmentId ? 1 : 0)) };
        const text = serializeDjSegmentManifest(m);
        ok(text === `${JSON.stringify(sorted, null, 2)}\n`, "serialized text differs from the sorted, indented JSON");
        expect(parseDjSegmentManifest(text)).toEqual(sorted);
        ok(serializeDjSegmentManifest(parseDjSegmentManifest(text)) === text, "second serialization differs");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
