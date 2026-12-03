import { LEGACY_LICENCE_POLICY, licenceFits, type LicencePolicy } from "./policy";
import type { LicenseIndex, LicenseManifest, LicenseRow } from "./types";

export function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * Build lookups over the manifest. The manifest is a closed world: unlisted means unplayable. A station passes
 * LICENCE_POLICY (createStation does); the default is the rules from before the station template.
 */
export function indexManifest(manifest: LicenseManifest, policy: LicencePolicy = LEGACY_LICENCE_POLICY): LicenseIndex {
  const byFile = new Map<string, LicenseRow>();
  const assets = Array.isArray(manifest?.assets) ? manifest.assets : [];
  for (const row of assets) {
    if (row && typeof row.file === "string") byFile.set(normalizePath(row.file), row);
  }
  const row = (file: string) => (typeof file === "string" ? byFile.get(normalizePath(file)) : undefined);

  return {
    isApproved(file, kind) {
      const r = row(file);
      return r !== undefined && r.allowed === true && r.kind === kind && licenceFits(r, policy);
    },
    row,
    title: (file) => row(file)?.title,
    artist: (file) => row(file)?.artist,
  };
}
