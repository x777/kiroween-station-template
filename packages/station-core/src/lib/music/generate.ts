// Music_Generator core (generated-music Req 1 to 3). No file I/O; the script caches, writes and deletes.
// The station's music identity comes in with the inputs: music.briefs for every brief and caption, music.houseBand
// as every track's artist (station-template task 9.9).
import { measureAudioDurationMs, sniffAudioFormat } from "../dj/audio-duration";
import type { ContentRules, Persona } from "../dj/types";
import type { LicencePolicy } from "../licenses/policy";
import type { LicenseManifest } from "../licenses/types";
import type { LlmProvider } from "../providers/llm/types";
import type { MusicProvider, MusicResult } from "../providers/music/types";
import type { Playlist } from "../scheduler/types";
import { briefOf, briefViolations, resolveBrief, titleKey, type BriefContext, type MusicBriefs } from "./brief";
import { instrumentalLyrics, musicCaption } from "./caption";
import { generatedFileFor, mergeGeneratedMusic } from "./catalog";
import { MUSIC_MAX_MS, MUSIC_MIN_MS } from "./constants";
import type { BriefCode, GeneratedTrack, MusicCatalog, MusicReport, MusicReportEntry, TrackBrief, TrackSlot } from "./types";

export interface BriefInput {
  slots: readonly TrackSlot[];
  personas: readonly Persona[];
  rules: ContentRules;
  licenses: LicenseManifest;
  catalog: MusicCatalog;
  /** music.briefs of the station config: the style, tempo range and word bank of each planned block. */
  musicBriefs: MusicBriefs;
  /** Briefs saved by an earlier run of this plan; reused when still valid (resume, Req 3.5). */
  cached?: readonly TrackBrief[];
}

export interface BriefOutput {
  briefs: TrackBrief[];
  codes: Record<string, BriefCode[]>;
}

const personaFor = (personas: readonly Persona[], blockId: string) => personas.find((p) => p.blockId === blockId);

/**
 * One valid brief per slot with titles unique across the whole music catalog (Req 1). Titles of music
 * that this plan does not replace are reserved first.
 */
export async function prepareBriefs(input: BriefInput, llm: LlmProvider, signal: AbortSignal): Promise<BriefOutput> {
  const planned = new Set(input.slots.map((s) => s.trackId));
  const plannedFiles = new Set(input.catalog.tracks.filter((t) => planned.has(t.trackId)).map((t) => t.file));
  const usedTitles = new Set<string>();
  for (const r of input.licenses.assets) if (r.kind === "music" && !plannedFiles.has(r.file) && r.title) usedTitles.add(titleKey(r.title));
  const ctx: BriefContext = { rules: input.rules, reservedNames: input.personas.map((p) => p.displayName), usedTitles, briefs: input.musicBriefs };
  const cached = new Map((input.cached ?? []).map((b) => [b.trackId, b]));

  const briefs: TrackBrief[] = [];
  const codes: Record<string, BriefCode[]> = {};
  for (const slot of input.slots) {
    const old = cached.get(slot.trackId);
    if (old && old.blockId === slot.blockId && briefViolations(old, slot.blockId, ctx).length === 0) {
      usedTitles.add(titleKey(old.title));
      briefs.push({ ...old, instruments: [...old.instruments] });
      codes[slot.trackId] = [];
      continue;
    }
    const r = await resolveBrief(slot, personaFor(input.personas, slot.blockId), ctx, llm, signal);
    briefs.push(r.brief);
    codes[slot.trackId] = r.codes;
  }
  return { briefs, codes };
}

export interface RenderInput {
  slots: readonly TrackSlot[];
  briefs: readonly TrackBrief[];
  briefCodes?: Readonly<Record<string, BriefCode[]>>;
  durationSec: number;
  licenses: LicenseManifest;
  playlist: Playlist;
  catalog: MusicCatalog;
  today: string;
  seed: string;
  replacePlaceholders: boolean;
  /** music.briefs of the station config: each slot's block style goes into its caption. */
  musicBriefs: MusicBriefs;
  /** music.houseBand: the artist of every generated track. */
  houseBand: string;
  /** identity.name, named in the notes of the new licence rows. */
  stationName?: string;
  /** Labels the new licence rows; absent: the rules from before the station template. */
  licencePolicy?: LicencePolicy;
}

export interface RenderPorts {
  music: MusicProvider;
  llmName: LlmProvider["name"];
  log(line: string): void;
  now?: () => number;
}

export interface RenderOutput {
  produced: GeneratedTrack[];
  staged: { file: string; bytes: Uint8Array }[];
  licenses: LicenseManifest;
  playlist: Playlist;
  catalog: MusicCatalog;
  removeFiles: string[];
  report: MusicReport;
}

const minutes = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

/** Render every brief, keep only measured audio inside the bounds, and merge it into the catalog (Req 2, 3). */
export async function renderTracks(input: RenderInput, ports: RenderPorts, signal: AbortSignal): Promise<RenderOutput> {
  const now = ports.now ?? (() => Date.now());
  // Every slot's block needs its brief for the caption; checked before the first (slow) render.
  const styles = new Map(input.slots.map((s) => [s.blockId, briefOf(input.musicBriefs, s.blockId).style]));
  const briefs = new Map(input.briefs.map((b) => [b.trackId, b]));
  const produced: GeneratedTrack[] = [];
  const staged: RenderOutput["staged"] = [];
  const entries: MusicReportEntry[] = [];
  const generator = `${ports.music.name}:${ports.music.model}`;
  const lyrics = instrumentalLyrics(input.durationSec);

  for (const [i, slot] of input.slots.entries()) {
    const brief = briefs.get(slot.trackId);
    const entry: MusicReportEntry = {
      trackId: slot.trackId,
      blockId: slot.blockId,
      brief: brief?.source ?? "template",
      briefCodes: [...(input.briefCodes?.[slot.trackId] ?? [])],
      render: "failed",
    };
    entries.push(entry);
    if (!brief) {
      entry.detail = "no brief";
      continue;
    }
    const caption = musicCaption(brief, styles.get(slot.blockId)!);
    const started = now();
    ports.log(`[${i + 1}/${input.slots.length}] ${slot.trackId} "${brief.title}": rendering up to ${input.durationSec} s with ${generator}...`);
    let res: MusicResult;
    try {
      res = await ports.music.generate({ caption, lyrics, durationSec: input.durationSec, seed: slot.seed }, signal);
    } catch (e) {
      res = { ok: false, code: "music-error", detail: (e as Error)?.message ?? "provider threw" };
    }
    if (!res.ok) {
      entry.detail = `${res.code}${res.detail ? `: ${res.detail}` : ""}`;
      ports.log(`    failed: ${entry.detail}`);
      continue;
    }
    const ext = sniffAudioFormat(res.bytes);
    const measured = measureAudioDurationMs(res.bytes);
    if (!ext || measured === undefined) {
      entry.render = "unmeasurable";
      ports.log("    failed: the audio could not be measured");
      continue;
    }
    const durationMs = Math.round(measured);
    entry.durationMs = durationMs;
    if (durationMs < MUSIC_MIN_MS || durationMs > MUSIC_MAX_MS) {
      entry.render = "out-of-bounds";
      ports.log(`    skipped: ${Math.round(durationMs / 1000)} s is outside ${MUSIC_MIN_MS / 1000}-${MUSIC_MAX_MS / 1000} s`);
      continue;
    }
    const track: GeneratedTrack = { ...brief, instruments: [...brief.instruments], file: generatedFileFor(slot.trackId, ext), artist: input.houseBand, durationMs, seed: slot.seed, generator, caption };
    produced.push(track);
    staged.push({ file: track.file, bytes: res.bytes });
    entry.render = "written";
    ports.log(`    done: ${Math.round(durationMs / 1000)} s of audio in ${minutes(now() - started)}`);
  }

  const merged = mergeGeneratedMusic({
    licenses: input.licenses,
    playlist: input.playlist,
    catalog: input.catalog,
    produced,
    today: input.today,
    replacePlaceholders: input.replacePlaceholders,
    ...(input.stationName !== undefined ? { stationName: input.stationName } : {}),
    ...(input.licencePolicy !== undefined ? { licencePolicy: input.licencePolicy } : {}),
  });
  const counts = {
    written: entries.filter((e) => e.render === "written").length,
    failed: entries.filter((e) => e.render !== "written").length,
    templateBriefs: entries.filter((e) => e.brief === "template").length,
  };
  return {
    produced,
    staged,
    ...merged,
    report: { seed: input.seed, providers: { llm: ports.llmName, music: generator }, tracks: entries, counts },
  };
}
