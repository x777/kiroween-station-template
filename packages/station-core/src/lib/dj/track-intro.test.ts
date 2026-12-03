import { describe, expect, it } from "vitest";
import { parseSegmentManifest } from "../scheduler/load-inputs";
import { parseSchedule, serializeSchedule } from "../scheduler/schedule-json";
import { runGeneration } from "./generate";
import { parseDjSegmentManifest, serializeDjSegmentManifest } from "./manifest-codec";
import { FakeLlm, FakeTts, VirtualClock } from "./testing/fake-providers";
import { committedContent } from "../../test/dj-content";
import { buildSegmentPlan, trackIntroIdFor } from "./segment-plan";

const row = { segmentId: "evening-host-intro-gen-evening-01", personaId: "evening-host", kind: "intro", assetFile: "", text: "Here it is.", durationMs: 9000, blockId: "evening" as const };

describe("track intro fields (generated-music Req 4, 5)", () => {
  it("both manifest parsers keep trackFile and reject an empty one", () => {
    const m = { segments: [{ ...row, trackFile: "public/audio/music/gen-evening-01.mp3" }] };
    expect(parseDjSegmentManifest(serializeDjSegmentManifest(m)).segments[0]!.trackFile).toBe("public/audio/music/gen-evening-01.mp3");
    expect(parseSegmentManifest(m).segments[0]!.trackFile).toBe("public/audio/music/gen-evening-01.mp3");
    expect(() => parseSegmentManifest({ segments: [{ ...row, trackFile: "" }] })).toThrow(/trackFile/);
    expect(() => parseDjSegmentManifest(JSON.stringify({ segments: [{ ...row, trackFile: 3 }] }))).toThrow(/trackFile/);
  });

  it("schedule JSON round-trips introFor", () => {
    const s = { date: "2026-12-02", seed: "s", items: [{ id: "a", type: "dj" as const, startMs: 0, durationMs: 9000, endMs: 9000, blockId: "evening" as const, introFor: "public/audio/music/gen-evening-01.mp3" }] };
    expect(parseSchedule(serializeSchedule(s))).toEqual(s);
  });

  it("the generator writes trackFile on the row and the script of a track intro", async () => {
    const content = committedContent();
    const [first] = content.playlist.entries;
    const tracks = [{ trackId: "gen-evening-01", file: first!.file, blockId: first!.blockId, title: "", mood: "warm and easy", tempoBpm: 84, instruments: ["piano"] }];
    const plan = buildSegmentPlan({ personas: content.personas, blockConfig: content.blockConfig, playlist: content.playlist, licenses: content.licenses, seed: "s", tracks });
    const intro = plan.find((p) => p.trackFile !== undefined)!;
    expect(intro.segmentId).toBe(trackIntroIdFor("evening-host", "gen-evening-01"));
    const clock = new VirtualClock();
    const out = await runGeneration(
      { plan: [intro], personas: content.personas, rules: content.rules, voices: { voices: [] }, existing: { segments: [] }, licenses: content.manifest, today: "2026-12-02", seed: "s" },
      { llm: new FakeLlm("ollama", false, ["valid"], clock), tts: new FakeTts("mock", [{ kind: "text-only" }]), now: clock.now, sleep: clock.sleep, log: () => {} },
    );
    expect(out.manifest.segments[0]!.trackFile).toBe(first!.file);
    expect(out.scripts[0]!.trackFile).toBe(first!.file);
  });
});
