// Block grid engine (station-template design, "Block grid engine"; Req 5.1, 5.5). normalizeBlocks turns either block
// input into one shape in which every block carries its own daily window:
// - a Block_Grid: every block names a `start` and runs to the next block's start, the latest start wrapping past
//   midnight to the first, so unique starts tile the UTC day by construction;
// - the legacy block-config.json shape: a `late-night` block with a window and `evening` as its complement. The
//   legacy lateNightOverrunMs becomes the late-night block's overrunMs, and the late-night block opens with a hand-off.
// resolveGridIntervals expands every window into absolute intervals from the previous midnight to two days later.
// Pure. blocks.ts builds resolveBlockIntervals on this module, which reads blocks.ts only for a type.
import type { BlockInterval } from "./blocks";
import { LATE_NIGHT_OVERRUN_MS } from "./constants";
import type { BlockConfig, BlockDefinition, BlockId, LegacyBlockId, TimeWindow } from "./types";
import { DAY_MS, midnightUtc, parseHhMm } from "./utc-day";

/** The blocks of the legacy shape, in the order the two-block engine built them. */
export const LEGACY_BLOCK_IDS: readonly LegacyBlockId[] = ["evening", "late-night"];
const LEGACY_COMPLEMENT: LegacyBlockId = "evening";
const LEGACY_WINDOW: LegacyBlockId = "late-night";

/** A block after normalisation: its window is always set, whatever shape the config had. */
export interface NormalizedBlock extends BlockDefinition {
  /** The daily window [start, end), "HH:MM" UTC. */
  window: TimeWindow;
  /** Milliseconds after UTC midnight at which the window opens. */
  startTod: number;
  /** Length of the daily window: DAY_MS for a block on air all day, 0 for a block that is never on air. */
  spanMs: number;
  /** The block opens with a hand-off segment. */
  handOffIn: boolean;
}

/**
 * Blocks with their windows, in config order (the legacy shape: evening, then late-night). Every block on air keeps
 * a `start`, so normalising a normalised config gives the same config. The station's segment types ride along
 * unchanged (station-template task 9.17).
 */
export interface NormalizedBlockConfig extends BlockConfig {
  blocks: NormalizedBlock[];
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";

const blocksOf = (config: BlockConfig): BlockDefinition[] =>
  (isObj(config) && Array.isArray(config.blocks) ? config.blocks : []).filter((b): b is BlockDefinition => isObj(b));

/** The segment types of a config, to carry into its normalised form; nothing when it declares none. */
const segmentTypesOf = (config: BlockConfig): Pick<BlockConfig, "segmentTypes"> =>
  isObj(config) && Array.isArray(config.segmentTypes) ? { segmentTypes: config.segmentTypes } : {};

/** The first definition of each block id, in config order, as findBlock reads them. */
function uniqueBlocks(config: BlockConfig): BlockDefinition[] {
  const seen = new Set<BlockId>();
  const out: BlockDefinition[] = [];
  for (const b of blocksOf(config)) {
    if (seen.has(b.blockId)) continue;
    seen.add(b.blockId);
    out.push(b);
  }
  return out;
}

/** A config is a Block_Grid when any block names its start; otherwise it has the legacy shape. */
export function isBlockGrid(config: BlockConfig): boolean {
  return blocksOf(config).some((b) => typeof b.start === "string");
}

const validOverrun = (ms: unknown): number | undefined => (Number.isInteger(ms) && (ms as number) >= 0 ? (ms as number) : undefined);

function isHhMm(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try {
    parseHhMm(text);
    return true;
  } catch {
    return false;
  }
}

function normalized(def: BlockDefinition, window: TimeWindow, startTod: number, spanMs: number, handOffIn: boolean, overrunMs: number | undefined): NormalizedBlock {
  const out: NormalizedBlock = { ...def, window: { startHhMm: window.startHhMm, endHhMm: window.endHhMm }, startTod, spanMs, handOffIn };
  delete out.start;
  delete out.overrunMs;
  if (spanMs > 0) out.start = window.startHhMm;
  if (overrunMs !== undefined) out.overrunMs = overrunMs;
  return out;
}

function normalizeGrid(config: BlockConfig): NormalizedBlockConfig {
  const blocks = uniqueBlocks(config);
  // Sorted by start; the sort is stable, so of two blocks with the same start the first in config order goes on air
  // and the other never does (the Config_Validator rejects such a grid).
  const timed = blocks.flatMap((b) => (typeof b.start === "string" ? [{ b, tod: parseHhMm(b.start) }] : []));
  timed.sort((x, y) => x.tod - y.tod);
  const onAir = timed.filter((t, i) => i === 0 || t.tod !== timed[i - 1]!.tod);
  const windows = new Map<BlockDefinition, { window: TimeWindow; startTod: number; spanMs: number }>();
  onAir.forEach((t, i) => {
    const next = onAir[(i + 1) % onAir.length]!;
    const spanMs = onAir.length === 1 ? DAY_MS : (next.tod - t.tod + DAY_MS) % DAY_MS;
    windows.set(t.b, { window: { startHhMm: t.b.start!, endHhMm: next.b.start! }, startTod: t.tod, spanMs });
  });
  return {
    blocks: blocks.map((b) => {
      const handOffIn = b.handOffIn === true;
      const overrunMs = validOverrun(b.overrunMs);
      const w = windows.get(b);
      if (w) return normalized(b, w.window, w.startTod, w.spanMs, handOffIn, overrunMs);
      // Never on air: an empty window anchored at the block's own start (or its earlier window, so a normalised
      // config normalises to itself).
      const earlier = b.window?.startHhMm;
      const anchor = typeof b.start === "string" ? b.start : isHhMm(earlier) ? earlier : "00:00";
      return normalized(b, { startHhMm: anchor, endHhMm: anchor }, parseHhMm(anchor), 0, handOffIn, overrunMs);
    }),
    ...segmentTypesOf(config),
  };
}

function normalizeLegacy(config: BlockConfig): NormalizedBlockConfig {
  const blocks = blocksOf(config);
  // A missing block runs as the two-block engine ran it: its own id as persona, no beds, no DJ slots.
  const def = (blockId: LegacyBlockId): BlockDefinition =>
    blocks.find((b) => b.blockId === blockId) ?? { blockId, personaId: blockId, beds: [], playlistRules: { allowDjSlots: false } };
  const evening = def(LEGACY_COMPLEMENT);
  const late = def(LEGACY_WINDOW);
  const w = late.window;
  const startTod = w ? parseHhMm(w.startHhMm) : 0;
  const endTod = w ? parseHhMm(w.endHhMm) : 0;
  const overrunMs = validOverrun(config.lateNightOverrunMs) ?? LATE_NIGHT_OVERRUN_MS;
  if (!w || startTod === endTod) {
    // No late-night window: evening runs all day.
    const anchor = w?.startHhMm ?? "00:00";
    return {
      blocks: [
        normalized(evening, { startHhMm: "00:00", endHhMm: "00:00" }, 0, DAY_MS, false, undefined),
        normalized(late, { startHhMm: anchor, endHhMm: anchor }, startTod, 0, true, overrunMs),
      ],
      ...segmentTypesOf(config),
    };
  }
  const lateSpan = (endTod - startTod + DAY_MS) % DAY_MS;
  return {
    blocks: [
      normalized(evening, { startHhMm: w.endHhMm, endHhMm: w.startHhMm }, endTod, DAY_MS - lateSpan, false, undefined),
      normalized(late, { startHhMm: w.startHhMm, endHhMm: w.endHhMm }, startTod, lateSpan, true, overrunMs),
    ],
    ...segmentTypesOf(config),
  };
}

/**
 * One block shape for any block count (station-template Req 5.1, 5.5). A grid keeps its blocks in config order and
 * gets the windows [start, next start); a legacy config gets its late-night window, evening as the complement
 * [window end, window start), and lateNightOverrunMs (else LATE_NIGHT_OVERRUN_MS) as the late-night overrunMs.
 * Throws on a start or window that is not HH:MM, as the two-block engine did.
 */
export function normalizeBlocks(config: BlockConfig): NormalizedBlockConfig {
  return isBlockGrid(config) ? normalizeGrid(config) : normalizeLegacy(config);
}

/**
 * Ids of the blocks that open with a hand-off: grid blocks with handOffIn, or the legacy late-night block. Reads no
 * time, so it never throws.
 */
export function handOffBlockIds(config: BlockConfig): ReadonlySet<BlockId> {
  if (!isBlockGrid(config)) return new Set(blocksOf(config).some((b) => b.blockId === LEGACY_WINDOW) ? [LEGACY_WINDOW] : []);
  return new Set(uniqueBlocks(config).filter((b) => b.handOffIn === true).map((b) => b.blockId));
}

/**
 * Ids of the blocks a config names, in the order the engine builds them: every legacy block (a missing one runs
 * empty), or each grid block once, in config order. Reads no time, so it never throws.
 */
export function blockIdsOf(config: BlockConfig): BlockId[] {
  return isBlockGrid(config) ? uniqueBlocks(config).map((b) => b.blockId) : [...LEGACY_BLOCK_IDS];
}

/**
 * Absolute intervals of a normalised grid around a date: every window from midnight of the previous day to midnight
 * two days later, sorted, with the days of an all-day block joined into one interval. Unique starts tile the day, so
 * the intervals are contiguous and never overlap, and every instant in range maps to one block.
 */
export function resolveGridIntervals(date: string, config: NormalizedBlockConfig): BlockInterval[] {
  const dayStart = midnightUtc(date);
  const from = dayStart - DAY_MS;
  const to = dayStart + 2 * DAY_MS;
  const raw: BlockInterval[] = [];
  for (const b of config.blocks) {
    if (!(b.spanMs > 0)) continue;
    for (let d = -2; d <= 2; d++) {
      const start = dayStart + d * DAY_MS + b.startTod;
      const s = Math.max(start, from);
      const e = Math.min(start + b.spanMs, to);
      if (s < e) raw.push({ blockId: b.blockId, startMs: s, endMs: e });
    }
  }
  raw.sort((a, b) => a.startMs - b.startMs);
  const out: BlockInterval[] = [];
  for (const iv of raw) {
    const last = out[out.length - 1];
    if (last && last.blockId === iv.blockId && last.endMs === iv.startMs) last.endMs = iv.endMs;
    else out.push(iv);
  }
  return out;
}
