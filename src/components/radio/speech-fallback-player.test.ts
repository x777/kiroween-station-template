import { describe, expect, it, vi } from "vitest";
import { speechStartAt } from "@station/core/lib/dj/speech-offset";
import { resolvePlayback } from "@station/core/lib/scheduler/resolve-playback";
import type { NowPlaying, Schedule, ScheduleItem } from "@station/core/lib/scheduler/types";
import { createSpeechFallbackPlayer, pickEnglishVoice } from "./speech-fallback-player";

const TEXT = "Hello there, night owls. This is Godwoken Air. Stay close to the dial tonight.";
const item: ScheduleItem = {
  id: "dj-1",
  type: "dj",
  startMs: 100_000,
  durationMs: 12_000,
  endMs: 112_000,
  blockId: "late-night",
  personaId: "late-night-host",
  segmentId: "late-night-host-intro-01",
  speechText: TEXT,
};
const np = (offsetMs: number, over: Partial<NowPlaying> = {}): NowPlaying => ({
  item,
  offsetMs,
  blockId: "late-night",
  personaId: "late-night-host",
  status: "speech-fallback",
  speechText: TEXT,
  ...over,
});

type Utt = { text: string; voice: SpeechSynthesisVoice | null; lang: string; onerror: ((ev: unknown) => void) | null };
function fakeSynth(voices: Partial<SpeechSynthesisVoice>[] = []) {
  const spoken: Utt[] = [];
  const synth = {
    speak: vi.fn((u: Utt) => spoken.push(u)),
    cancel: vi.fn(),
    getVoices: () => voices as SpeechSynthesisVoice[],
  };
  return { synth, spoken };
}
const utterance = (text: string): Utt => ({ text, voice: null, lang: "", onerror: null });

function timers() {
  const jobs: { at: number; fn: () => void; cancelled: boolean }[] = [];
  return {
    jobs,
    scheduleAt: (at: number, fn: () => void) => {
      const job = { at, fn, cancelled: false };
      jobs.push(job);
      return () => (job.cancelled = true);
    },
    runUntil: (t: number) => jobs.filter((j) => j.at <= t && !j.cancelled).forEach((j) => j.fn()),
  };
}

describe("Speech_Fallback_Player (ai-dj-tts Req 10)", () => {
  it("starts speaking from the nearest sentence start (Req 10.1)", () => {
    const { synth, spoken } = fakeSynth();
    const t = timers();
    const p = createSpeechFallbackPlayer({ synth, onUnavailable: vi.fn(), scheduleAt: t.scheduleAt, createUtterance: utterance });
    p.update(np(5_000), item.startMs + 5_000);
    expect(spoken).toHaveLength(1);
    const from = speechStartAt(TEXT, 5_000, item.durationMs);
    expect(from).toBeGreaterThan(0);
    expect(spoken[0]!.text).toBe(TEXT.slice(from));
  });

  it("starts at the beginning when joining at offset 0", () => {
    const { synth, spoken } = fakeSynth();
    const p = createSpeechFallbackPlayer({ synth, onUnavailable: vi.fn(), scheduleAt: timers().scheduleAt, createUtterance: utterance });
    p.update(np(0), item.startMs);
    expect(spoken[0]!.text).toBe(TEXT);
  });

  it("cancels speech at the slot end (Req 10.2)", () => {
    const { synth } = fakeSynth();
    const t = timers();
    const p = createSpeechFallbackPlayer({ synth, onUnavailable: vi.fn(), scheduleAt: t.scheduleAt, createUtterance: utterance });
    p.update(np(0), item.startMs);
    expect(t.jobs[0]!.at).toBe(item.endMs);
    synth.cancel.mockClear();
    t.runUntil(item.endMs);
    expect(synth.cancel).toHaveBeenCalled();
  });

  it("does not restart the same item on repeated updates", () => {
    const { synth, spoken } = fakeSynth();
    const p = createSpeechFallbackPlayer({ synth, onUnavailable: vi.fn(), scheduleAt: timers().scheduleAt, createUtterance: utterance });
    p.update(np(0), item.startMs);
    p.update(np(1_000), item.startMs + 1_000);
    expect(spoken).toHaveLength(1);
  });

  it("stops when the status leaves speech-fallback", () => {
    const { synth } = fakeSynth();
    const p = createSpeechFallbackPlayer({ synth, onUnavailable: vi.fn(), scheduleAt: timers().scheduleAt, createUtterance: utterance });
    p.update(np(0), item.startMs);
    synth.cancel.mockClear();
    p.update(np(0, { status: "ok" }), item.startMs);
    expect(synth.cancel).toHaveBeenCalled();
  });

  it("picks an English voice by language code, else keeps the default (Req 10.4)", () => {
    const fr = { lang: "fr-FR", name: "Fr" } as SpeechSynthesisVoice;
    const en = { lang: "en-GB", name: "En" } as SpeechSynthesisVoice;
    expect(pickEnglishVoice([fr, en])).toBe(en);
    expect(pickEnglishVoice([fr])).toBeUndefined();

    const withEn = fakeSynth([fr, en]);
    createSpeechFallbackPlayer({ synth: withEn.synth, onUnavailable: vi.fn(), scheduleAt: timers().scheduleAt, createUtterance: utterance }).update(np(0), item.startMs);
    expect(withEn.spoken[0]!.voice).toBe(en);

    const frOnly = fakeSynth([fr]);
    createSpeechFallbackPlayer({ synth: frOnly.synth, onUnavailable: vi.fn(), scheduleAt: timers().scheduleAt, createUtterance: utterance }).update(np(0), item.startMs);
    expect(frOnly.spoken[0]!.voice).toBeNull();
  });

  it("reports speech:<id> when speechSynthesis is missing (Req 10.3)", () => {
    const onUnavailable = vi.fn();
    createSpeechFallbackPlayer({ synth: undefined, onUnavailable, scheduleAt: timers().scheduleAt, createUtterance: utterance }).update(np(0), item.startMs);
    expect(onUnavailable).toHaveBeenCalledWith("speech:dj-1");
  });

  it("reports speech:<id> on an utterance error event (Req 10.3)", () => {
    const { synth, spoken } = fakeSynth();
    const onUnavailable = vi.fn();
    createSpeechFallbackPlayer({ synth, onUnavailable, scheduleAt: timers().scheduleAt, createUtterance: utterance }).update(np(0), item.startMs);
    spoken[0]!.onerror!({ error: "synthesis-failed" });
    expect(onUnavailable).toHaveBeenCalledWith("speech:dj-1");
  });

  it("the resolver's speech-fallback NowPlaying carries the stored text for the now-playing line (Req 10.5)", () => {
    const schedule: Schedule = { date: "2026-11-26", seed: 0, items: [item] };
    const r = resolvePlayback(schedule, item.startMs + 2_000, new Set());
    expect(r.status).toBe("speech-fallback");
    expect(r.speechText).toBe(TEXT);
  });
});
