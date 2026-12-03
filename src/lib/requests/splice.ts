// Splice planning shared by the Request_Selector and the Air_Log_Overlay, so the server only
// assigns slots the client can apply, and both compute the same on-air items.
//
// A request replaces one base music item (the Air_Slot) with a request-read DJ item and the
// requested track. The base items after them are kept at their original times: the splice
// resumes at the first base item of the same block occurrence that starts at or after the
// end of the requested track, and the gap before it is filled with legal idents/beds (cut to
// fit) and at most one silence no longer than DEAD_AIR_BOUND_MS. Nothing after the resume
// point moves, so block occurrences, late-night windows and later items stay as in the base.
import type { LicenseIndex } from "@station/core/lib/licenses/types";
import { findBlock } from "@station/core/lib/scheduler/blocks";
import { DEAD_AIR_BOUND_MS } from "@station/core/lib/scheduler/constants";
import type { BlockConfig, BlockId, ScheduleItem } from "@station/core/lib/scheduler/types";

export interface FillAsset {
  file: string;
  type: "ident" | "bed";
  durationMs: number;
}

export interface FillPiece {
  type: "ident" | "bed" | "silence";
  assetFile?: string;
  durationMs: number;
}

export interface SplicePlan {
  slotIndex: number;
  /** Index of the first base item kept after the splice. */
  resumeIndex: number;
  /** Start of the requested track = slot start + read duration. */
  trackStartMs: number;
  /** End of the requested track. */
  trackEndMs: number;
  fill: FillPiece[];
}

/** Approved idents/beds of the block, else of every block (as buildSchedule borrows). Sorted for determinism. */
export function fillAssetsFor(blockConfig: BlockConfig, blockId: BlockId, licenses: LicenseIndex): FillAsset[] {
  const of = (b: BlockId): FillAsset[] => {
    const beds = findBlock(blockConfig, b)?.beds;
    if (!Array.isArray(beds)) return [];
    const out: FillAsset[] = [];
    for (const bed of beds) {
      if (!bed || typeof bed.file !== "string" || !Number.isInteger(bed.durationMs) || bed.durationMs <= 0) continue;
      const kind = licenses.row(bed.file)?.kind;
      if (kind !== "ident" && kind !== "sfx" && kind !== "dj") continue;
      if (!licenses.isApproved(bed.file, kind)) continue;
      out.push({ file: bed.file, type: kind === "ident" ? "ident" : "bed", durationMs: bed.durationMs });
    }
    return out;
  };
  const own = of(blockId);
  const list = own.length ? own : [...of("evening"), ...of("late-night")];
  return list.sort((a, b) => b.durationMs - a.durationMs || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** Fill exactly `gap` ms; null when it cannot be done without dead air beyond the bound. */
function planFill(gap: number, fill: readonly FillAsset[], nextIsSilence: boolean): FillPiece[] | null {
  const pieces: FillPiece[] = [];
  let remaining = gap;
  while (remaining > 0) {
    if (remaining <= DEAD_AIR_BOUND_MS && !nextIsSilence) {
      pieces.push({ type: "silence", durationMs: remaining });
      break;
    }
    if (fill.length === 0) return null;
    // Longest asset that fits whole, else the shortest cut to fit. `fill` is sorted longest first.
    const whole = fill.find((f) => f.durationMs <= remaining);
    const f = whole ?? fill[fill.length - 1]!;
    const d = Math.min(f.durationMs, remaining);
    pieces.push({ type: f.type, assetFile: f.file, durationMs: d });
    remaining -= d;
  }
  return pieces;
}

/**
 * Plan the splice of a request read (`readMs`) and track (`trackMs`) at base item `slotIndex`.
 * Null when the slot is not a music item or the requested track would not end before another
 * base item of the same block occurrence starts.
 */
export function planSplice(
  items: readonly ScheduleItem[],
  slotIndex: number,
  readMs: number,
  trackMs: number,
  fill: readonly FillAsset[],
): SplicePlan | null {
  const slot = items[slotIndex];
  if (!slot || slot.type !== "music") return null;
  if (!Number.isInteger(readMs) || readMs <= 0 || !Number.isInteger(trackMs) || trackMs <= 0) return null;
  const trackStartMs = slot.startMs + readMs;
  const trackEndMs = trackStartMs + trackMs;
  for (let k = slotIndex + 1; k < items.length; k++) {
    const it = items[k]!;
    if (it.blockId !== slot.blockId || it.startMs !== items[k - 1]!.endMs) return null; // left the occurrence
    if (it.startMs < trackEndMs) continue;
    const pieces = planFill(it.startMs - trackEndMs, fill, it.type === "silence");
    return pieces ? { slotIndex, resumeIndex: k, trackStartMs, trackEndMs, fill: pieces } : null;
  }
  return null;
}
