// Speech_Fallback_Player (ai-dj-tts Req 10). Client only: reads stored DJ text with the browser
// speechSynthesis API when the resolver reports `speech-fallback`. Imports no LLM/TTS provider.
import { speechStartAt } from "@station/core/lib/dj/speech-offset";
import { speechUnavailableKey } from "@station/core/lib/scheduler/unavailable";
import type { NowPlaying } from "@station/core/lib/scheduler/types";

export interface UtteranceLike {
  text: string;
  voice: SpeechSynthesisVoice | null;
  lang: string;
  onerror: ((ev: unknown) => void) | null;
}
/** The parts of window.speechSynthesis the player uses. */
export interface SynthLike {
  speak(u: UtteranceLike): void;
  cancel(): void;
  getVoices(): SpeechSynthesisVoice[];
}

export interface SpeechFallbackPlayer {
  /** Call whenever NowPlaying changes. */
  update(np: NowPlaying, stationNowMs: number): void;
  dispose(): void;
}

export interface SpeechFallbackOptions {
  /** window.speechSynthesis, injected; undefined when the browser has none. */
  synth: SynthLike | undefined;
  /** The caller adds the key with markUnavailable and resolves again. */
  onUnavailable(key: string): void;
  /** Run fn at station time ms; returns a cancel function. */
  scheduleAt(ms: number, fn: () => void): () => void;
  /** Utterance constructor, injected for tests; defaults to the global SpeechSynthesisUtterance. */
  createUtterance?: (text: string) => UtteranceLike;
}

/** First voice whose language is English; undefined keeps the browser default (Req 10.4). */
export function pickEnglishVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  return voices.find((v) => typeof v.lang === "string" && v.lang.toLowerCase().startsWith("en"));
}

export function createSpeechFallbackPlayer(opts: SpeechFallbackOptions): SpeechFallbackPlayer {
  let currentId: string | undefined;
  let cancelTimer: (() => void) | undefined;
  const reported = new Set<string>();

  const report = (itemId: string) => {
    const key = speechUnavailableKey(itemId);
    if (reported.has(key)) return;
    reported.add(key);
    opts.onUnavailable(key);
  };

  const stop = () => {
    cancelTimer?.();
    cancelTimer = undefined;
    if (currentId !== undefined) {
      try {
        opts.synth?.cancel();
      } catch {
        // nothing to stop
      }
    }
    currentId = undefined;
  };

  const makeUtterance =
    opts.createUtterance ??
    ((text: string) => new (globalThis as unknown as { SpeechSynthesisUtterance: new (t: string) => UtteranceLike }).SpeechSynthesisUtterance(text));

  return {
    update(np, stationNowMs) {
      if (np.status !== "speech-fallback" || !np.speechText) {
        stop();
        return;
      }
      const item = np.item;
      if (currentId === item.id) return;
      stop();
      const synth = opts.synth;
      if (!synth) {
        report(item.id);
        return;
      }
      const text = np.speechText;
      const from = speechStartAt(text, np.offsetMs, item.durationMs);
      try {
        synth.cancel();
        const u = makeUtterance(text.slice(from));
        const voice = pickEnglishVoice(synth.getVoices() ?? []);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        }
        const id = item.id;
        u.onerror = () => {
          if (currentId === id) stop();
          report(id);
        };
        currentId = id;
        synth.speak(u);
        cancelTimer = opts.scheduleAt(Math.max(item.endMs, stationNowMs), () => {
          if (currentId === id) stop();
        });
      } catch {
        currentId = undefined;
        report(item.id);
      }
    },
    dispose() {
      stop();
    },
  };
}
