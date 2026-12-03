// Shared fast-check generators for listener-requests property tests (Req 11.1, 11.2).
import fc from "fast-check";
import { WORDS, testRules } from "@station/core/lib/dj/testing/arbitraries";
import { committedContent } from "@station/core/test/dj-content";
import type { LicenseRow } from "@station/core/lib/licenses/types";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import { buildSchedule } from "@station/core/lib/scheduler/build-schedule";
import { arbScheduleInputs } from "@station/core/lib/scheduler/testing/arbitraries";
import type { BlockId, Playlist, PlaylistEntry, Schedule, ScheduleInputs } from "@station/core/lib/scheduler/types";
import { DEDICATION_MAX, DISPLAY_NAME_MAX, REQUEST_TTL_MS } from "../constants";
import { REJECT_REASONS } from "../reject-reason";
import { selectRequests } from "../selector";
import type { AirAssignment, AirLog, RequestRecord2 } from "../types";

export const T0 = Date.UTC(2026, 10, 26, 12, 0);
const BLOCKS: readonly BlockId[] = ["evening", "late-night"];

export const arbRequestId = fc.stringMatching(/^[A-Za-z0-9_-]{6,22}$/);
const arbKey = fc.stringMatching(/^[a-f0-9]{8,16}$/);
export const arbTime = fc.integer({ min: T0 - 86_400_000, max: T0 + 86_400_000 });

// ---------- Request records and Air_Logs ----------

export const arbRecord: fc.Arbitrary<RequestRecord2> = fc
  .record({
    requestId: arbRequestId,
    listenerKey: arbKey,
    networkKey: arbKey,
    trackFile: fc.constantFrom("public/audio/music/a.mp3", "public/audio/music/b.mp3", "public/audio/music/x.mp3"),
    displayName: fc.string({ maxLength: 32 }),
    dedication: fc.string({ maxLength: 60 }),
    submittedMs: arbTime,
    rejectReason: fc.option(fc.constantFrom(...REJECT_REASONS), { nil: undefined, freq: 3 }),
  })
  .map(({ rejectReason, ...r }) => (rejectReason ? { ...r, rejectReason } : r));

export function arbAssignmentFor(requestId: fc.Arbitrary<string>, airedMs: fc.Arbitrary<number>): fc.Arbitrary<AirAssignment> {
  return fc.record({
    requestId,
    airedMs,
    blockId: fc.constantFrom(...BLOCKS),
    personaId: fc.constantFrom("evening-host", "late-night-host"),
    readText: fc.string({ minLength: 1, maxLength: 80 }),
    readDurationMs: fc.integer({ min: 1, max: 60_000 }),
    trackFile: fc.constantFrom("public/audio/music/a.mp3", "public/audio/music/b.mp3"),
    assignedMs: arbTime,
  });
}

export const arbAirLog: fc.Arbitrary<AirLog> = fc
  .array(arbAssignmentFor(arbRequestId, arbTime), { maxLength: 6 })
  .map((assignments) => ({ assignments }));

/** A record with an Air_Log that may (or may not) hold an assignment for it, at any time. */
export const arbStatusCase = arbRecord.chain((record) =>
  fc
    .record({
      hasAssignment: fc.boolean(),
      airedOffset: fc.oneof(fc.integer({ min: 0, max: REQUEST_TTL_MS }), fc.integer({ min: -60_000, max: REQUEST_TTL_MS + 600_000 })),
      others: arbAirLog,
    })
    .chain(({ hasAssignment, airedOffset, others }) => {
      const airedMs = record.submittedMs + airedOffset;
      const own = hasAssignment ? arbAssignmentFor(fc.constant(record.requestId), fc.constant(airedMs)).map((a) => [a]) : fc.constant([]);
      return own.map((mine) => ({ record, airLog: { assignments: [...others.assignments, ...mine] }, airedMs: hasAssignment ? airedMs : undefined }));
    }),
);

/** Station times biased to exactly the TTL boundary and exactly the Aired_Time. */
export function arbTimeFor(record: RequestRecord2, airedMs?: number): fc.Arbitrary<number> {
  const ttl = record.submittedMs + REQUEST_TTL_MS;
  const exact = [ttl, ttl - 1, record.submittedMs, ...(airedMs !== undefined ? [airedMs, airedMs - 1, airedMs + 1] : [])];
  return fc.oneof(fc.constantFrom(...exact), fc.integer({ min: record.submittedMs - 60_000, max: ttl + 3_600_000 }));
}

// ---------- Listener text ----------

const MIXED_CASE = (s: string) =>
  fc.array(fc.boolean(), { minLength: s.length, maxLength: s.length }).map((flags) =>
    [...s].map((c, i) => (flags[i] ? c.toUpperCase() : c.toLowerCase())).join(""),
  );

/** Fragments that the Moderator must catch or must normalize away. */
export const arbHostileFragment = fc.oneof(
  fc.constantFrom("Spotify", "sponsored by", "promo code", "idiot", "Drake", "crypto", "weather").chain(MIXED_CASE),
  fc.constantFrom("https://example.org", "http://x.y", "ftp://files", "www.example.com", "example.com", "night.fm", "WWW.Radio.Net"),
  fc.constantFrom("me@example.org", "owl@night", "a@b"),
  fc.constantFrom("5551234567", "555-123-4567", "555 123 4567", "+1 (555) 123.4567", "1234567"),
  fc.constantFrom("<b>hi</b>", "<script>", "</i>", "[link](https://x)", "**bold**", "`code`", "*em*", "_em_", "&amp;", "~~gone~~"),
  fc.constantFrom("\u0000", "\u0007", "\u001b", "\t", "\n", "\r\n", "\u200b", "\u202e", "\ufeff", "\u00a0", "\u2003"),
  fc.constantFrom("\uff33\uff50\uff4f\uff54\uff49\uff46\uff59", "\ufb01ne", "\u2460", "e\u0301", "\u1e9b\u0323", "\u2126"),
);

const arbPlainWord = fc.constantFrom(...WORDS);

/** Names and dedications built from neutral words, hostile fragments and random text. */
export function arbListenerText(maxWords: number): fc.Arbitrary<string> {
  return fc
    .array(fc.oneof({ arbitrary: arbPlainWord, weight: 5 }, { arbitrary: arbHostileFragment, weight: 2 }, { arbitrary: fc.string({ maxLength: 6 }), weight: 1 }), {
      maxLength: maxWords,
    })
    .chain((parts) =>
      fc.array(fc.constantFrom(" ", "  ", "", "\t", " \u00a0"), { minLength: parts.length, maxLength: parts.length }).map((seps) =>
        parts.map((p, i) => p + (seps[i] ?? " ")).join(""),
      ),
    );
}

/** Lengths right around the limits after normalization. */
export const arbBoundaryName = fc.integer({ min: DISPLAY_NAME_MAX - 2, max: DISPLAY_NAME_MAX + 2 }).map((n) => "n".repeat(n));
export const arbBoundaryDedication = fc.integer({ min: DEDICATION_MAX - 2, max: DEDICATION_MAX + 2 }).map((n) => "d".repeat(n));

export const arbName = fc.oneof(arbListenerText(5), arbBoundaryName, fc.string({ maxLength: 40 }));
export const arbDedicationText = fc.oneof(arbListenerText(30), arbBoundaryDedication, fc.constant(""), fc.string({ maxLength: 220 }));

// ---------- Catalog ----------

export type CatalogStatus = "approved" | "missing" | "disallowed" | "non-cc0" | "wrong-kind";

export interface CatalogCase {
  playlist: Playlist;
  assets: LicenseRow[];
  files: string[];
}

export const arbCatalogCase: fc.Arbitrary<CatalogCase> = fc
  .array(
    fc.record({
      status: fc.constantFrom<CatalogStatus>("approved", "approved", "missing", "disallowed", "non-cc0", "wrong-kind"),
      inPlaylist: fc.constantFrom<"evening" | "late-night" | "both" | "none">("evening", "late-night", "both", "none"),
    }),
    { maxLength: 8 },
  )
  .map((tracks) => {
    const assets: LicenseRow[] = [];
    const entries: PlaylistEntry[] = [];
    const files: string[] = [];
    tracks.forEach((t, i) => {
      const file = `public/audio/music/c${i}.mp3`;
      files.push(file);
      const row = (kind: LicenseRow["kind"], license: string, allowed: boolean): LicenseRow => ({
        file, kind, title: `Song ${i}`, artist: `Artist ${i}`, license, sourceUrl: "https://example.org/cc0", dateAdded: "2026-11-26", allowed,
      });
      if (t.status === "approved") assets.push(row("music", "CC0-1.0", true));
      if (t.status === "disallowed") assets.push(row("music", "CC0-1.0", false));
      if (t.status === "non-cc0") assets.push(row("music", "CC-BY-4.0", true));
      if (t.status === "wrong-kind") assets.push(row("ident", "CC0-1.0", true));
      for (const b of BLOCKS) if (t.inPlaylist === b || t.inPlaylist === "both") entries.push({ file, blockId: b, durationMs: 60_000 });
    });
    return { playlist: { entries }, assets, files: [...files, "public/audio/music/unknown.mp3", ""] };
  });

// ---------- Selector and overlay cases ----------

let committed: ReturnType<typeof committedContent> | undefined;
/** Committed personas and content rules (loaded once). */
export function committedPersonas() {
  committed ??= committedContent();
  return committed;
}

export interface ScheduleCase {
  inputs: ScheduleInputs;
  schedule: Schedule;
  licenses: ReturnType<typeof indexManifest>;
  stationTime: number;
  records: RequestRecord2[];
}

/** Base Schedules from the real scheduler, queued records for catalog and non-catalog tracks. */
export const arbScheduleCase: fc.Arbitrary<ScheduleCase> = arbScheduleInputs
  .map(({ inputs }) => ({ inputs, schedule: buildSchedule(inputs).schedule }))
  .filter(({ schedule }) => schedule.items.length > 0)
  .chain(({ inputs, schedule }) => {
    const first = schedule.items[0]!.startMs;
    const last = schedule.items[schedule.items.length - 1]!.endMs;
    const all = [...new Set(inputs.playlist.entries.map((e) => e.file)), "public/audio/music/not-listed.mp3"];
    const approved = all.filter((f) => f.endsWith("-approved.mp3"));
    const files = approved.length ? [...approved, ...approved, ...approved, ...all] : all;
    return fc
      .record({
        stationTime: fc.integer({ min: first - 600_000, max: last }),
        recs: fc.array(
          fc.record({
            file: fc.constantFrom(...files),
            age: fc.integer({ min: 0, max: REQUEST_TTL_MS + 60_000 }),
            name: fc.constantFrom("Night Owl", "Ada", "The Lamp Keeper", "Moth"),
            dedication: fc.constantFrom("", "for the late shift", "for everyone still awake"),
          }),
          { maxLength: 6 },
        ),
      })
      .map(({ stationTime, recs }) => ({
        inputs,
        schedule,
        licenses: indexManifest(inputs.manifest),
        stationTime,
        records: recs.map((r, i) => ({
          requestId: `r${i}`,
          listenerKey: `l${i}`,
          networkKey: `n${i % 2}`,
          trackFile: r.file,
          displayName: r.name,
          dedication: r.dedication,
          submittedMs: stationTime - r.age,
        })),
      }));
  });

export const selectorContext = (c: ScheduleCase) => ({
  personas: committedPersonas().personas,
  blockConfig: c.inputs.blockConfig,
  playlist: c.inputs.playlist,
  licenses: c.licenses,
  rules: testRules(),
});

export interface OverlayCase extends ScheduleCase {
  airLog: AirLog;
  /** Request ids of the assignments the selector made (all valid). */
  validIds: string[];
}

/**
 * Air_Logs from the real Request_Selector (run at two times so several requests land), plus
 * random invalid assignments: unknown tracks, misaligned Aired_Times, out-of-bounds reads.
 */
export const arbOverlayCase: fc.Arbitrary<OverlayCase> = arbScheduleCase.chain((c) => {
  const ctx = selectorContext(c);
  const first = selectRequests({ ...ctx, active: c.records, airLog: { assignments: [] }, baseSchedule: c.schedule, stationTime: c.stationTime });
  const items = c.schedule.items;
  const musicStarts = items.filter((it) => it.type === "music").map((it) => it.startMs);
  const arbBadTime = fc.oneof(
    fc.integer({ min: items[0]!.startMs, max: items[items.length - 1]!.endMs }),
    musicStarts.length ? fc.constantFrom(...musicStarts) : fc.constant(items[0]!.startMs),
  );
  const catalogFiles = [...new Set(c.inputs.playlist.entries.map((e) => e.file))];
  const arbBad = arbAssignmentFor(fc.stringMatching(/^bad[0-9]{1,3}$/), arbBadTime).chain((a) =>
    catalogFiles.length ? fc.constantFrom(a.trackFile, ...catalogFiles).map((trackFile) => ({ ...a, trackFile })) : fc.constant(a),
  );
  return fc.array(arbBad, { maxLength: 3 }).map((bad) => ({
    ...c,
    airLog: { assignments: [...first.assignments, ...bad] },
    validIds: first.assignments.map((a) => a.requestId),
  }));
});

