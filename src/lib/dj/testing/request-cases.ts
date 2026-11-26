// Request_Read_Composer cases: personas, block config and a catalog with one approved track per block.
import fc from "fast-check";
import type { LicenseRow } from "@/lib/licenses/types";
import type { BlockConfig, Playlist } from "@/lib/scheduler/types";
import type { Persona, RequestRecord } from "../types";
import { IDENT_ROWS, arbBlockConfig, arbCatalogString, arbPersonaPair, arbSlotStart, requestFor } from "./arbitraries";

export const TRACKS = { evening: "public/audio/music/evening-req.mp3", "late-night": "public/audio/music/late-req.mp3" } as const;

export interface RequestCase {
  personas: Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  assets: LicenseRow[];
  slotStartMs: number;
  titles: Record<"evening" | "late-night", { title: string; artist: string }>;
}

/** Title or artist up to 80 characters, sometimes long. */
const arbLongCatalog = fc.oneof(
  arbCatalogString,
  fc.array(arbCatalogString, { minLength: 5, maxLength: 20 }).map((xs) => xs.join(" ").slice(0, 80).trim()),
);

export const arbRequestCase: fc.Arbitrary<RequestCase> = fc
  .record({
    personas: arbPersonaPair,
    blockConfig: arbBlockConfig,
    slotStartMs: arbSlotStart,
    evening: fc.record({ title: arbLongCatalog, artist: arbLongCatalog }),
    late: fc.record({ title: arbLongCatalog, artist: arbLongCatalog }),
  })
  .map((g) => {
    const row = (file: string, t: { title: string; artist: string }): LicenseRow => ({
      file,
      kind: "music",
      title: t.title,
      artist: t.artist,
      license: "CC0-1.0",
      sourceUrl: "https://example.org/cc0",
      dateAdded: "2026-11-26",
      allowed: true,
    });
    return {
      personas: g.personas,
      blockConfig: g.blockConfig,
      slotStartMs: g.slotStartMs,
      playlist: {
        entries: [
          { file: TRACKS.evening, blockId: "evening", durationMs: 120_000 },
          { file: TRACKS["late-night"], blockId: "late-night", durationMs: 120_000 },
        ],
      },
      assets: [...IDENT_ROWS, row(TRACKS.evening, g.evening), row(TRACKS["late-night"], g.late)],
      titles: { evening: g.evening, "late-night": g.late },
    };
  });

/** A case plus a request for whichever track belongs to the block on air at the slot start. */
export function withRequest(c: RequestCase, onAir: "evening" | "late-night"): fc.Arbitrary<RequestRecord> {
  return requestFor(TRACKS[onAir]);
}
