import type { LicenseIndex, LicenseKind, LicenseManifest, LicenseRow } from "./types";

/** Licenses accepted per kind. Music is CC0 only (mirrors scripts/hooks/guards.mjs). */
export const ALLOWED_LICENSES: Record<LicenseKind, readonly string[]> = {
  music: ["CC0-1.0"],
  dj: ["CC0-1.0", "generated"],
  ident: ["CC0-1.0", "generated"],
  sfx: ["CC0-1.0", "generated"],
};

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Build lookups over the manifest. The manifest is a closed world: unlisted means unplayable. */
export function indexManifest(manifest: LicenseManifest): LicenseIndex {
  const byFile = new Map<string, LicenseRow>();
  const assets = Array.isArray(manifest?.assets) ? manifest.assets : [];
  for (const row of assets) {
    if (row && typeof row.file === "string") byFile.set(normalizePath(row.file), row);
  }
  const row = (file: string) => (typeof file === "string" ? byFile.get(normalizePath(file)) : undefined);

  return {
    isApproved(file, kind) {
      const r = row(file);
      if (!r || r.allowed !== true || r.kind !== kind) return false;
      const allowed = ALLOWED_LICENSES[kind];
      if (!allowed || !allowed.includes(r.license)) return false;
      if (r.license === "generated" && !r.generator) return false;
      return true;
    },
    row,
    title: (file) => row(file)?.title,
    artist: (file) => row(file)?.artist,
  };
}
