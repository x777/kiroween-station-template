// Segment_Manifest_Codec (Req 9.1, 9.2, 9.7 to 9.9).
import { LEGACY_BLOCK_IDS } from "../scheduler/block-grid";
import type { BlockId } from "../scheduler/types";
import type { DjSegmentGenerator, DjSegmentManifest, DjSegmentRow } from "./types";

export class SegmentManifestParseError extends Error {
  rowIndex?: number;
  field?: string;
  constructor(message: string, rowIndex?: number, field?: string) {
    super(message);
    this.name = "SegmentManifestParseError";
    if (rowIndex !== undefined) this.rowIndex = rowIndex;
    if (field !== undefined) this.field = field;
  }
}

/** Who may have written a row's copy (CopySource): `lines` is an owner-verified line of the station. */
const LLM_NAMES = ["cloudflare", "groq", "gemini", "ollama", "mock", "fallback", "lines"];
const TTS_NAMES = ["cloudflare", "piper", "kokoro", "mock", "none"];
const STRING_FIELDS = ["segmentId", "personaId", "kind", "assetFile", "text"] as const;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Parse a manifest document. Throws SegmentManifestParseError naming `segments[<i>].<field>`. `blockIds` are the blocks
 * of the station's grid; the legacy evening and late-night by default.
 */
export function parseDjSegmentManifest(json: string, blockIds: readonly BlockId[] = LEGACY_BLOCK_IDS): DjSegmentManifest {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch (e) {
    throw new SegmentManifestParseError(`manifest: invalid JSON (${(e as Error).message})`);
  }
  if (!isObj(doc)) throw new SegmentManifestParseError("manifest: must be an object");
  if (!Array.isArray(doc.segments)) throw new SegmentManifestParseError("manifest.segments: must be an array", undefined, "segments");

  const segments = doc.segments.map((s, i): DjSegmentRow => {
    const fail = (field: string, why: string): never => {
      throw new SegmentManifestParseError(`segments[${i}].${field}: ${why}`, i, field);
    };
    if (!isObj(s)) throw new SegmentManifestParseError(`segments[${i}]: must be an object`, i);
    for (const f of STRING_FIELDS) if (typeof s[f] !== "string") fail(f, "must be a string");
    if (!Number.isInteger(s.durationMs) || (s.durationMs as number) <= 0) fail("durationMs", "must be a positive integer");
    if (!blockIds.includes(s.blockId as BlockId)) fail("blockId", `must be one of ${blockIds.join(", ")}`);
    const row: DjSegmentRow = {
      segmentId: s.segmentId as string,
      personaId: s.personaId as string,
      kind: s.kind as string,
      assetFile: s.assetFile as string,
      text: s.text as string,
      durationMs: s.durationMs as number,
      blockId: s.blockId as BlockId,
    };
    if (s.trackFile !== undefined) {
      if (typeof s.trackFile !== "string" || s.trackFile === "") fail("trackFile", "must be a non-empty string");
      row.trackFile = s.trackFile as string;
    }
    if (s.mentions !== undefined) {
      if (!Array.isArray(s.mentions) || !s.mentions.every((m) => typeof m === "string")) fail("mentions", "must be an array of strings");
      row.mentions = [...(s.mentions as string[])];
    }
    if (s.generator !== undefined) {
      const g = s.generator;
      if (!isObj(g) || !LLM_NAMES.includes(g.llm as string) || !TTS_NAMES.includes(g.tts as string)) {
        fail("generator", `must be { llm: ${LLM_NAMES.join("|")}, tts: ${TTS_NAMES.join("|")} }`);
      }
      row.generator = { llm: (g as Obj).llm, tts: (g as Obj).tts } as DjSegmentGenerator;
    }
    return row;
  });
  return { segments };
}

const byId = (a: DjSegmentRow, b: DjSegmentRow) => (a.segmentId < b.segmentId ? -1 : a.segmentId > b.segmentId ? 1 : 0);

export function sortSegments(m: DjSegmentManifest): DjSegmentManifest {
  return { segments: [...m.segments].sort(byId) };
}

/** Rows sorted by segmentId, two-space indentation, trailing newline. */
export function serializeDjSegmentManifest(m: DjSegmentManifest): string {
  return `${JSON.stringify(sortSegments(m), null, 2)}\n`;
}
