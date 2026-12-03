// Segment_Generator core (Req 2.7, 2.8, 4.7, 6.4 to 6.7, 7, 8.1 to 8.3, 9.1 to 9.4, 9.6, 9.10).
// No file I/O and no timestamps: the script stages, writes and deletes files.
import type { LicenseManifest, LicenseRow } from "../licenses/types";
import type { LlmProvider } from "../providers/llm/types";
import type { TtsProvider, TtsResult } from "../providers/tts/types";
import { sniffAudioFormat, measureAudioDurationMs } from "./audio-duration";
import { buildCopyPrompt } from "./copy-prompt";
import { extractMentions, validateCopy, validateScript } from "./copy-validator";
import {
  DJ_SEGMENT_MAX_MS,
  DJ_SEGMENT_MIN_MS,
  LENGTH_RETRY_LIMIT,
  LENGTH_RETRY_WORD_FACTOR,
  LLM_MIN_INTERVAL_MS,
  LLM_TIMEOUT_MS,
  TTS_TIMEOUT_MS,
} from "./constants";
import { mergeLicenses, mergeManifest } from "./merge";
import { fallbackLinesFor } from "./segment-plan";
import type {
  ContentRules,
  CopySource,
  DjSegmentManifest,
  DjSegmentRow,
  GenerationReport,
  Persona,
  PlannedKind,
  PlannedLine,
  ReportEntry,
  SegmentPlanItem,
  SegmentScript,
  VoiceRegistry,
} from "./types";
import { allowedVoice } from "./voices";
import { estimateDurationMs } from "./words";

export const DJ_AUDIO_DIR = "public/audio/dj";

export interface GenerationPorts {
  llm: LlmProvider;
  tts: TtsProvider;
  sleep(ms: number): Promise<void>;
  /** For the rate limiter only; never affects output. */
  now(): number;
  log(line: string): void;
}

export interface GenerationInput<K extends string = PlannedKind> {
  /** The Segment_Plan: the base kinds, or any kind the station declares. */
  plan: readonly SegmentPlanItem<K>[];
  personas: readonly Persona[];
  rules: ContentRules;
  voices: VoiceRegistry;
  existing: DjSegmentManifest;
  licenses: LicenseManifest;
  /** YYYY-MM-DD, only for new license rows. */
  today: string;
  seed: string;
}

export interface GenerationOutput {
  manifest: DjSegmentManifest;
  licenses: LicenseManifest;
  stagedAudio: { file: string; bytes: Uint8Array }[];
  filesToDelete: string[];
  scripts: SegmentScript[];
  report: GenerationReport;
}

/** Licence-row titles of the base kinds. A station's own kinds take labelOf's generic label (station-template Req 6.3). */
const KIND_LABEL: Readonly<Record<string, string>> = {
  intro: "Intro",
  "back-announce": "Back-announce",
  "station-ident": "Station ident",
  "hand-off": "Hand-off",
} satisfies Record<PlannedKind, string>;

/** "Intro", "Hand-off"; a station's own kind reads as its name, such as "History note". */
export function labelOf(kind: string): string {
  if (Object.hasOwn(KIND_LABEL, kind)) return KIND_LABEL[kind]!;
  const words = kind.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The copy of a `lines` segment: the owner-verified line as written, inside the persona's template when it has one. */
export function lineCopy(line: PlannedLine): string {
  return line.template === undefined ? line.text : line.template.split("{line}").join(line.text);
}

/** Measured, recognised audio for a segment; only this is ever staged. */
interface SpokenAudio {
  bytes: Uint8Array;
  ext: "wav" | "mp3";
  durationMs: number;
  voiceId: string;
  licenseUrl: string;
}

/** Speech for one text: the audio when there is any, and the duration its row would get. */
interface Spoken {
  audio?: SpokenAudio;
  durationMs: number;
}

/** Run `fn` with an abort signal; resolve to `onTimeout` after `ms`, or `onError` if it throws. */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, onTimeout: T, onError: T): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(onTimeout);
    }, ms);
  });
  try {
    return await Promise.race([fn(controller.signal).catch(() => onError), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function runGeneration(input: GenerationInput<string>, ports: GenerationPorts): Promise<GenerationOutput> {
  const { llm, tts } = ports;
  const produced: DjSegmentRow[] = [];
  const stagedAudio: GenerationOutput["stagedAudio"] = [];
  const addLicenses: LicenseRow[] = [];
  const removeFiles = new Set<string>();
  const filesToDelete: string[] = [];
  const scripts: SegmentScript[] = [];
  const entries: ReportEntry[] = [];
  const existingById = new Map(input.existing.segments.map((r) => [r.segmentId, r]));
  const existingLicense = new Map(input.licenses.assets.map((r) => [r.file, r]));
  let lastCallStart: number | undefined;

  const rateLimit = async () => {
    if (!llm.network) return;
    if (lastCallStart !== undefined) {
      const wait = lastCallStart + LLM_MIN_INTERVAL_MS - ports.now();
      if (wait > 0) await ports.sleep(wait);
    }
    // Never let a clock that runs backwards shorten the next interval.
    lastCallStart = Math.max(ports.now(), lastCallStart !== undefined ? lastCallStart + LLM_MIN_INTERVAL_MS : -Infinity);
  };

  for (const item of input.plan) {
    const persona = input.personas.find((p) => p.personaId === item.personaId);
    const entry: ReportEntry = { segmentId: item.segmentId, llm: "fallback", validation: "fallback", tts: "skipped", outcome: "omitted", codes: [] };
    entries.push(entry);
    if (!persona) continue;

    const lines = fallbackLinesFor(persona, item.kind);
    const fallbackLine = lines.length ? lines[item.fallbackIndex % lines.length]! : "";
    let maxWords = persona.maxWords;
    let text = "";
    let mentions: string[] = [];
    let llmName: CopySource = "fallback";

    // The voice depends only on the persona and the TTS provider, so it is looked up once per segment.
    let voiceId = "";
    let licenseUrl = "";
    let canSpeak = tts.name === "mock";
    if (tts.name !== "mock") {
      const voice = allowedVoice(input.voices, tts.name, persona.voices[tts.name]);
      if (!voice) {
        entry.codes.push({ code: "voice-not-allowed", detail: `${tts.name}:${persona.voices[tts.name] ?? "(none)"}` });
      } else {
        voiceId = voice.voiceId;
        licenseUrl = voice.licenseUrl;
        canSpeak = true;
      }
    }

    /** Speech and duration for `spokenText` (Req 6, 7.1, 7.2, 8.1). Records TTS outcome and codes on the entry. */
    const speak = async (spokenText: string): Promise<Spoken> => {
      let audio: SpokenAudio | undefined;
      if (!canSpeak) {
        entry.tts = "skipped";
      } else {
        const ttsResult: TtsResult = await withTimeout(
          (signal) => tts.synthesize(spokenText, voiceId, signal),
          TTS_TIMEOUT_MS,
          { ok: false as const, code: "tts-timeout" as const },
          { ok: false as const, code: "tts-error" as const, detail: "provider threw" },
        );
        if (!ttsResult.ok) {
          entry.codes.push({ code: ttsResult.code, ...(ttsResult.detail !== undefined ? { detail: ttsResult.detail } : {}) });
          entry.tts = "failed";
        } else if (ttsResult.kind === "text-only") {
          entry.tts = "text-only";
        } else {
          const measured = measureAudioDurationMs(ttsResult.bytes);
          const ext = sniffAudioFormat(ttsResult.bytes);
          if (measured === undefined || ext === undefined) {
            entry.codes.push({ code: "tts-unmeasurable" });
            entry.tts = "failed";
          } else {
            audio = { bytes: ttsResult.bytes, ext, durationMs: measured, voiceId, licenseUrl };
            entry.tts = "audio";
          }
        }
      }
      const durationMs = audio ? audio.durationMs : estimateDurationMs(spokenText);
      entry.durationMs = durationMs;
      return audio ? { audio, durationMs } : { durationMs };
    };

    let spoken: Spoken = { durationMs: 0 };
    // A `lines` kind reads its owner-verified line: no LlmProvider call, no rewrite, no retry. A line that fails the
    // Copy_Validator or the persona's maxWords is rejected unspoken, and the segment is omitted (station-template
    // Req 6.4, 6.5, 7.4).
    if (item.line) {
      llmName = "lines";
      entry.llm = llmName;
      const v = validateScript(lineCopy(item.line), [], { allowedMentions: [], maxWords }, input.rules);
      if (v.ok) {
        text = v.script.text;
        entry.validation = "accepted";
        spoken = await speak(text);
      } else {
        entry.validation = "rejected";
        for (const viol of v.violations) entry.codes.push({ code: viol.code, ...(viol.detail !== undefined ? { detail: viol.detail } : {}) });
      }
    }
    for (let attempt = 0; !item.line; attempt++) {
      // Copy.
      const prompt = buildCopyPrompt(item, persona, input.rules, maxWords);
      await rateLimit();
      const res = await withTimeout(
        (signal) => llm.generate(prompt, signal),
        LLM_TIMEOUT_MS,
        { ok: false as const, code: "llm-timeout" as const },
        { ok: false as const, code: "llm-error" as const, detail: "provider threw" },
      );
      let accepted = false;
      if (res.ok) {
        const v = validateCopy(res.text, prompt, input.rules);
        if (v.ok) {
          text = v.script.text;
          mentions = v.script.mentions;
          llmName = llm.name;
          accepted = true;
        } else {
          for (const viol of v.violations) entry.codes.push({ code: viol.code, ...(viol.detail !== undefined ? { detail: viol.detail } : {}) });
        }
      } else {
        entry.codes.push({ code: res.code, ...(res.detail !== undefined ? { detail: res.detail } : {}) });
      }
      if (!accepted) {
        text = fallbackLine;
        mentions = extractMentions(fallbackLine, item.allowedMentions);
        llmName = "fallback";
      }
      entry.llm = llmName;
      entry.validation = accepted ? "accepted" : "fallback";

      // Speech.
      spoken = await speak(text);

      if (spoken.durationMs > DJ_SEGMENT_MAX_MS && attempt < LENGTH_RETRY_LIMIT) {
        entry.codes.push({ code: "length-retry", detail: String(spoken.durationMs) });
        maxWords = Math.floor(maxWords * LENGTH_RETRY_WORD_FACTOR);
        continue;
      }
      break;
    }

    // LLM copy too short to fill a segment is replaced by the Fallback_Line instead of being dropped
    // (Req 7.6). Small local models often write fewer words than the prompt asks for.
    if (spoken.durationMs < DJ_SEGMENT_MIN_MS && !item.line && llmName !== "fallback" && fallbackLine !== "") {
      entry.codes.push({ code: "too-short", detail: String(spoken.durationMs) });
      text = fallbackLine;
      mentions = extractMentions(fallbackLine, item.allowedMentions);
      llmName = "fallback";
      entry.llm = llmName;
      entry.validation = "fallback";
      spoken = await speak(text);
    }
    const { audio, durationMs } = spoken;

    const previous = existingById.get(item.segmentId);
    const inBounds = Number.isInteger(durationMs) && durationMs >= DJ_SEGMENT_MIN_MS && durationMs <= DJ_SEGMENT_MAX_MS;
    let assetFile = "";
    if (!inBounds) {
      entry.outcome = "omitted";
      // A rejected line was never spoken, so its violations say why it is omitted.
      if (entry.validation !== "rejected") entry.codes.push({ code: "out-of-bounds", detail: String(durationMs) });
    } else {
      entry.outcome = "written";
      if (audio) {
        assetFile = `${DJ_AUDIO_DIR}/${item.segmentId}.${audio.ext}`;
        stagedAudio.push({ file: assetFile, bytes: audio.bytes });
        addLicenses.push({
          file: assetFile,
          kind: "dj",
          title: `${labelOf(item.kind)} (${item.personaId})`,
          artist: input.rules.stationName ?? persona.displayName,
          license: "generated",
          generator: `${tts.name}:${audio.voiceId}`,
          sourceUrl: audio.licenseUrl,
          dateAdded: existingLicense.get(assetFile)?.dateAdded || input.today,
          allowed: true,
        });
      }
      produced.push({
        segmentId: item.segmentId,
        personaId: item.personaId,
        kind: item.kind,
        assetFile,
        text,
        durationMs,
        blockId: item.blockId,
        ...(item.trackFile ? { trackFile: item.trackFile } : {}),
        mentions,
        generator: { llm: llmName, tts: audio ? tts.name : "none" },
      });
      scripts.push({
        segmentId: item.segmentId,
        personaId: item.personaId,
        blockId: item.blockId,
        kind: item.kind,
        text,
        mentions,
        provider: llmName,
        ...(item.trackFile ? { trackFile: item.trackFile } : {}),
        ...(item.line ? { line: { id: item.line.id, linesFile: item.line.linesFile } } : {}),
      });
    }
    // Old audio of this planned segment that the new row no longer uses (Req 7.4, 9.4).
    // Only generated files under public/audio/dj/ are ever deleted.
    if (previous && previous.assetFile && previous.assetFile !== assetFile && previous.assetFile.startsWith(`${DJ_AUDIO_DIR}/`)) {
      if (!filesToDelete.includes(previous.assetFile)) filesToDelete.push(previous.assetFile);
      removeFiles.add(previous.assetFile);
    }
  }

  const planIds = new Set(input.plan.map((p) => p.segmentId));
  const counts = {
    withAudio: entries.filter((e) => e.outcome === "written" && e.tts === "audio").length,
    textOnly: entries.filter((e) => e.outcome === "written" && e.tts !== "audio").length,
    omitted: entries.filter((e) => e.outcome === "omitted").length,
    failures: entries.filter((e) => e.tts === "failed" || e.validation !== "accepted").length,
  };
  ports.log(`DJ segments: ${counts.withAudio} with audio, ${counts.textOnly} text-only, ${counts.omitted} omitted, ${counts.failures} failures.`);
  return {
    manifest: mergeManifest(input.existing, planIds, produced),
    licenses: mergeLicenses(input.licenses, addLicenses, removeFiles),
    stagedAudio,
    filesToDelete,
    scripts,
    report: { seed: input.seed, providers: { llm: llm.name, tts: tts.name }, segments: entries, counts },
  };
}
