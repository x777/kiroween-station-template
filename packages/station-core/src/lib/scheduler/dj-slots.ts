import type { LicenseIndex } from "../licenses/types";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import type { Rng } from "./prng";
import type { BlockId, SegmentRow } from "./types";

export function hasApprovedAudio(segment: SegmentRow, licenses: LicenseIndex): boolean {
  return typeof segment.assetFile === "string" && segment.assetFile !== "" && licenses.isApproved(segment.assetFile, "dj");
}

export function hasStoredText(segment: SegmentRow): boolean {
  return typeof segment.text === "string" && segment.text.trim().length > 0;
}

/**
 * A segment may be scheduled in a block when it has approved audio or stored text (Req 9.1),
 * a measured duration inside [8000, 45000] ms (Req 9.2, 9.3), and the block's persona (Req 9.4).
 */
export function isValidSegment(segment: SegmentRow, licenses: LicenseIndex, blockId: BlockId, personaId: string): boolean {
  if (!segment || typeof segment !== "object") return false;
  return (
    (hasApprovedAudio(segment, licenses) || hasStoredText(segment)) &&
    Number.isInteger(segment.durationMs) &&
    segment.durationMs >= DJ_SEGMENT_MIN_MS &&
    segment.durationMs <= DJ_SEGMENT_MAX_MS &&
    segment.blockId === blockId &&
    segment.personaId === personaId
  );
}

export function chooseSegment(rng: Rng, candidates: readonly SegmentRow[]): SegmentRow | undefined {
  return candidates.length ? candidates[rng.pickIndex(candidates.length)] : undefined;
}

/** First `hand-off` segment among already-valid segments for the block and persona (Req 7.8). */
export function findHandOff(segments: readonly SegmentRow[], blockId: BlockId, personaId: string): SegmentRow | undefined {
  return segments.find((s) => s.kind === "hand-off" && s.blockId === blockId && s.personaId === personaId);
}
