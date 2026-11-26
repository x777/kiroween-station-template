// Merging generated outputs into the committed manifests (Req 5.5, 9.3, 9.4, 9.6).
import type { LicenseManifest, LicenseRow } from "@/lib/licenses/types";
import type { DjSegmentManifest, DjSegmentRow } from "./types";

/**
 * Produced rows replace rows with the same id in place; rows outside the plan stay unchanged;
 * planned ids with no produced row are dropped; new produced rows are appended in plan order.
 */
export function mergeManifest(existing: DjSegmentManifest, planIds: ReadonlySet<string>, produced: readonly DjSegmentRow[]): DjSegmentManifest {
  const byId = new Map(produced.map((r) => [r.segmentId, r]));
  const used = new Set<string>();
  const segments: DjSegmentRow[] = [];
  for (const row of existing.segments) {
    if (!planIds.has(row.segmentId)) {
      segments.push(row);
      continue;
    }
    const next = byId.get(row.segmentId);
    if (next && !used.has(row.segmentId)) {
      segments.push(next);
      used.add(row.segmentId);
    }
  }
  for (const r of produced) if (!used.has(r.segmentId)) {
    segments.push(r);
    used.add(r.segmentId);
  }
  return { segments };
}

/**
 * Adds or replaces rows for produced audio (keeping `dateAdded` of an existing row for the same
 * file) and drops rows whose file is in `removeFiles`.
 */
export function mergeLicenses(existing: LicenseManifest, add: readonly LicenseRow[], removeFiles: ReadonlySet<string>): LicenseManifest {
  const addByFile = new Map(add.map((r) => [r.file, r]));
  const used = new Set<string>();
  const assets: LicenseRow[] = [];
  for (const row of existing.assets) {
    const next = addByFile.get(row.file);
    if (next) {
      if (!used.has(row.file)) assets.push({ ...next, dateAdded: row.dateAdded || next.dateAdded });
      used.add(row.file);
      continue;
    }
    if (removeFiles.has(row.file)) continue;
    assets.push(row);
  }
  for (const r of add) if (!used.has(r.file)) {
    assets.push(r);
    used.add(r.file);
  }
  return { ...existing, assets };
}
