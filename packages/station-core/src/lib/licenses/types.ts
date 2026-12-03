/** `bed`: a bed the browser renders from a recipe (asset key `procedural:<presetId>`, no file). */
export type LicenseKind = "music" | "dj" | "ident" | "sfx" | "bed";

/** One row of content/licenses.json. */
export interface LicenseRow {
  file: string;
  kind: LicenseKind;
  title: string;
  artist: string;
  license: "CC0-1.0" | "PDM-1.0" | "generated" | string;
  sourceUrl: string;
  dateAdded: string;
  allowed: boolean;
  /** Required when license === "generated". */
  generator?: string;
  /** Required with PDM-1.0: what was checked, by whom and when. */
  verification?: string;
  /** True for stand-in assets that must be replaced by real CC0 media before launch. */
  placeholder?: boolean;
  notes?: string;
}

export interface LicenseManifest {
  version: number;
  assets: LicenseRow[];
}

export interface LicenseIndex {
  /** Approved_Asset test: row exists, allowed, kind matches, license fits the kind. */
  isApproved(file: string, kind: LicenseKind): boolean;
  row(file: string): LicenseRow | undefined;
  title(file: string): string | undefined;
  artist(file: string): string | undefined;
}
