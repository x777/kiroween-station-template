// Validate imported JSON (content/schedule, content/dj-segments, content/licenses.json) into
// typed scheduler inputs. No file system access: callers pass the already-imported JSON.
// parsePlaylist and parseSegmentManifest check block ids against the grid's blocks (createStation passes them;
// the legacy evening and late-night blocks by default). parseBlockConfig reads only the legacy block-config.json shape.
import type { LicenseManifest, LicenseRow } from "../licenses/types";
import { LEGACY_BLOCK_IDS } from "./block-grid";
import { parseHhMm } from "./blocks";
import type { BedEntry, BlockConfig, BlockDefinition, BlockId, Playlist, PlaylistEntry, SegmentManifest, SegmentRow } from "./types";

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const fail = (where: string, why: string): never => {
  throw new InputError(`${where}: ${why}`);
};
const str = (o: Obj, k: string, where: string) => (typeof o[k] === "string" ? (o[k] as string) : fail(where, `${k} must be a string`));
const posInt = (o: Obj, k: string, where: string) =>
  Number.isInteger(o[k]) && (o[k] as number) > 0 ? (o[k] as number) : fail(where, `${k} must be a positive integer`);
const blockId = (o: Obj, where: string, ids: readonly BlockId[] = LEGACY_BLOCK_IDS) =>
  ids.includes(o.blockId as BlockId) ? (o.blockId as BlockId) : fail(where, `blockId must be one of ${ids.join(", ")}`);
const arr = (o: Obj, k: string, where: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]) : fail(where, `${k} must be an array`));

export function parsePlaylist(json: unknown, blockIds: readonly BlockId[] = LEGACY_BLOCK_IDS): Playlist {
  if (!isObj(json)) fail("playlist", "must be an object");
  const entries = arr(json as Obj, "entries", "playlist").map((e, i): PlaylistEntry => {
    const where = `playlist.entries[${i}]`;
    if (!isObj(e)) return fail(where, "must be an object");
    const entry: PlaylistEntry = { file: str(e, "file", where), blockId: blockId(e, where, blockIds), durationMs: posInt(e, "durationMs", where) };
    if (e.rotationWeight !== undefined) entry.rotationWeight = posInt(e, "rotationWeight", where);
    return entry;
  });
  return { entries };
}

export function parseSegmentManifest(json: unknown, blockIds: readonly BlockId[] = LEGACY_BLOCK_IDS): SegmentManifest {
  if (!isObj(json)) fail("segments", "must be an object");
  const segments = arr(json as Obj, "segments", "segments").map((s, i): SegmentRow => {
    const where = `segments[${i}]`;
    if (!isObj(s)) return fail(where, "must be an object");
    const row: SegmentRow = {
      segmentId: str(s, "segmentId", where),
      personaId: str(s, "personaId", where),
      kind: str(s, "kind", where),
      assetFile: str(s, "assetFile", where),
      text: str(s, "text", where),
      durationMs: posInt(s, "durationMs", where),
      blockId: blockId(s, where, blockIds),
    };
    if (s.trackFile !== undefined) {
      if (typeof s.trackFile !== "string" || s.trackFile === "") fail(`${where}.trackFile`, "must be a non-empty string");
      row.trackFile = s.trackFile as string;
    }
    return row;
  });
  return { segments };
}

export function parseBlockConfig(json: unknown): BlockConfig {
  if (!isObj(json)) fail("blockConfig", "must be an object");
  const o = json as Obj;
  const blocks = arr(o, "blocks", "blockConfig").map((b, i): BlockDefinition => {
    const where = `blockConfig.blocks[${i}]`;
    if (!isObj(b)) return fail(where, "must be an object");
    const beds = arr(b, "beds", where).map((bed, j): BedEntry => {
      const w = `${where}.beds[${j}]`;
      if (!isObj(bed)) return fail(w, "must be an object");
      return { file: str(bed, "file", w), durationMs: posInt(bed, "durationMs", w) };
    });
    const rules = isObj(b.playlistRules) ? b.playlistRules : fail(where, "playlistRules must be an object");
    if (typeof rules.allowDjSlots !== "boolean") fail(where, "playlistRules.allowDjSlots must be a boolean");
    const def: BlockDefinition = {
      blockId: blockId(b, where),
      personaId: str(b, "personaId", where),
      beds,
      playlistRules: { allowDjSlots: rules.allowDjSlots as boolean },
    };
    if (rules.minTrackGapForDj !== undefined) {
      if (!Number.isInteger(rules.minTrackGapForDj) || (rules.minTrackGapForDj as number) < 0) fail(where, "minTrackGapForDj must be a non-negative integer");
      def.playlistRules.minTrackGapForDj = rules.minTrackGapForDj as number;
    }
    if (b.window !== undefined) {
      const w = isObj(b.window) ? b.window : fail(where, "window must be an object");
      const window = { startHhMm: str(w, "startHhMm", `${where}.window`), endHhMm: str(w, "endHhMm", `${where}.window`) };
      try {
        parseHhMm(window.startHhMm);
        parseHhMm(window.endHhMm);
      } catch (err) {
        fail(`${where}.window`, (err as Error).message);
      }
      def.window = window;
    }
    return def;
  });
  for (const id of LEGACY_BLOCK_IDS) if (!blocks.some((b) => b.blockId === id)) fail("blockConfig", `missing block "${id}"`);
  const config: BlockConfig = { blocks };
  if (o.lateNightOverrunMs !== undefined) {
    if (!Number.isInteger(o.lateNightOverrunMs) || (o.lateNightOverrunMs as number) < 0) fail("blockConfig", "lateNightOverrunMs must be a non-negative integer");
    config.lateNightOverrunMs = o.lateNightOverrunMs as number;
  }
  return config;
}

export function parseLicenseManifest(json: unknown): LicenseManifest {
  if (!isObj(json)) fail("licenses", "must be an object");
  const o = json as Obj;
  const assets = arr(o, "assets", "licenses").map((r, i) => {
    const where = `licenses.assets[${i}]`;
    if (!isObj(r)) return fail(where, "must be an object");
    str(r, "file", where);
    if (typeof r.allowed !== "boolean") fail(where, "allowed must be a boolean");
    return r as unknown as LicenseRow;
  });
  return { version: typeof o.version === "number" ? o.version : 1, assets };
}
