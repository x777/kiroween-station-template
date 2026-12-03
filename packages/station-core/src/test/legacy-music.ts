// The music pipeline on the legacy station (test-only helper; station-template task 9.9, Req 17.5). The core's brief,
// caption, render and credit functions take a station's music.briefs, music.houseBand and music.creditText, which the
// core no longer holds. The baseline music tests import these versions instead, changing only their import line: each
// one runs the core function with the legacy fixture config's music values filled in, so every assertion stays
// byte-identical.
import type { Persona } from "../lib/dj/types";
import type { LicenseManifest } from "../lib/licenses/types";
import * as brief from "../lib/music/brief";
import * as caption from "../lib/music/caption";
import * as credits from "../lib/music/credits";
import * as generate from "../lib/music/generate";
import type { TrackBrief, TrackSlot } from "../lib/music/types";
import type { LlmProvider } from "../lib/providers/llm/types";
import type { LegacyBlockId } from "../lib/scheduler/types";
import { CREDIT_TEXT, HOUSE_BAND, LEGACY_BRIEFS, STATION_NAME } from "./legacy-station";

export { parseBrief, titleCase, trackIdFor } from "../lib/music/brief";

/** A track slot of one of the two legacy blocks. */
export type LegacyTrackSlot = TrackSlot & { blockId: LegacyBlockId };

/** The core's plan for the legacy blocks; every slot's block is one the counts name, so a legacy block. */
export const planTracks = (counts: Readonly<Partial<Record<LegacyBlockId, number>>>, seed: string): LegacyTrackSlot[] =>
  brief.planTracks(counts, seed) as LegacyTrackSlot[];

/** A BriefContext that may leave out the station's briefs; the legacy fixture's are filled in. */
export type LegacyBriefContext = Omit<brief.BriefContext, "briefs"> & Partial<Pick<brief.BriefContext, "briefs">>;

// Spread last, so a context that names its own briefs keeps them; usedTitles stays the caller's Set.
const withBriefs = (ctx: LegacyBriefContext): brief.BriefContext => ({ briefs: LEGACY_BRIEFS, ...ctx });

export const briefViolations = (c: brief.BriefCandidate, blockId: string, ctx: LegacyBriefContext) => brief.briefViolations(c, blockId, withBriefs(ctx));

export const briefRequest = (slot: TrackSlot, persona: Persona | undefined, ctx: LegacyBriefContext) => brief.briefRequest(slot, persona, withBriefs(ctx));

export const templateBrief = (slot: TrackSlot, ctx: LegacyBriefContext) => brief.templateBrief(slot, withBriefs(ctx));

export const slotHints = (slot: TrackSlot) => brief.slotHints(slot, brief.briefOf(LEGACY_BRIEFS, slot.blockId));

/** The caption in the brief's legacy block style. */
export const musicCaption = (b: TrackBrief) => caption.musicCaption(b, brief.briefOf(LEGACY_BRIEFS, b.blockId).style);

export function prepareBriefs(
  input: Omit<generate.BriefInput, "musicBriefs"> & Partial<Pick<generate.BriefInput, "musicBriefs">>,
  llm: LlmProvider,
  signal: AbortSignal,
): Promise<generate.BriefOutput> {
  return generate.prepareBriefs({ musicBriefs: LEGACY_BRIEFS, ...input }, llm, signal);
}

export function renderTracks(
  input: Omit<generate.RenderInput, "musicBriefs" | "houseBand"> & Partial<Pick<generate.RenderInput, "musicBriefs" | "houseBand">>,
  ports: generate.RenderPorts,
  signal: AbortSignal,
): Promise<generate.RenderOutput> {
  return generate.renderTracks({ musicBriefs: LEGACY_BRIEFS, houseBand: HOUSE_BAND, stationName: STATION_NAME, ...input }, ports, signal);
}

/** The credit line in the legacy station's sentence. */
export const generatedMusicCredit = (manifest: LicenseManifest) => credits.generatedMusicCredit(manifest, CREDIT_TEXT);
