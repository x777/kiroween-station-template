// On-air disclosure that the music is machine-generated (generated-music Req 7.1). MiniMax-Music3's
// Acceptable Use Policy asks that machine-generated content in public be clearly disclosed. The sentence is
// music.creditText of the station config (station-template task 9.9; Req 3.7, 12.4).
import type { LicenseManifest } from "../licenses/types";
import { MODEL_DISPLAY, isGeneratedFile } from "./catalog";

/** Stands for the model names in music.creditText. */
export const CREDIT_MODEL_PLACEHOLDER = "{model}";

/**
 * Credit line when the manifest holds allowed generated music; undefined otherwise. `creditText` is the station's
 * sentence: {model} becomes " with " plus the display names of the models the generated rows name, joined by
 * " and ", or nothing when no row names a known model.
 */
export function generatedMusicCredit(manifest: LicenseManifest, creditText: string): string | undefined {
  const models = new Set<string>();
  let any = false;
  for (const r of Array.isArray(manifest?.assets) ? manifest.assets : []) {
    if (!r || r.kind !== "music" || r.allowed !== true || !isGeneratedFile(r.file) || typeof r.generator !== "string") continue;
    any = true;
    const name = MODEL_DISPLAY[r.generator];
    if (name) models.add(name);
  }
  if (!any) return undefined;
  const by = models.size ? ` with ${[...models].sort().join(" and ")}` : "";
  return creditText.split(CREDIT_MODEL_PLACEHOLDER).join(by);
}
