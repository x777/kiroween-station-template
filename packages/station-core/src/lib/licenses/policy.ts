// The licence policy (station-template Req 12.1, 12.3): which licence a row may carry, and so which asset may air. The
// runtime index (indexManifest) and the License_Guard (scripts/hooks/guards.mjs, which holds the same policy and rules in
// plain JavaScript; scripts/hooks/licence-policy.test.ts keeps them equal) both decide by it. Pure.
import type { LicenseKind, LicenseRow } from "./types";

export interface ModelLicence {
  /** The licence id that tracks made with the model carry. */
  licence: string;
  /** The model's name, for notes and the on-air credit. */
  display: string;
  licenceUrl: string;
  /** Whether its tracks may be dedicated CC0: false until that check is recorded in the licensing steering. */
  cc0Verified: false | { on: string; by: string; note: string };
}

export interface LicencePolicy {
  byKind: Readonly<Record<LicenseKind, readonly string[]>>;
  /** Keyed by a row's `generator`. */
  models: Readonly<Record<string, ModelLicence>>;
}

const SPOKEN_OR_MADE = ["CC0-1.0", "generated"];

/** The rules from before the station template: music is CC0 only, and no model has a licence of its own. */
export const LEGACY_LICENCE_POLICY: LicencePolicy = {
  byKind: { music: ["CC0-1.0"], dj: SPOKEN_OR_MADE, ident: SPOKEN_OR_MADE, sfx: SPOKEN_OR_MADE, bed: SPOKEN_OR_MADE },
  models: {},
};

/** Today's rules: music may also be verified public domain, or carry the licence of the model that made it. */
export const LICENCE_POLICY: LicencePolicy = {
  byKind: { ...LEGACY_LICENCE_POLICY.byKind, music: ["CC0-1.0", "PDM-1.0"] },
  models: {
    "comfyui:minimax-music3": {
      licence: "LicenseRef-MiniMax-Music3-Community",
      display: "MiniMax-Music3",
      licenceUrl: "https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE",
      cc0Verified: false,
    },
  },
};

const filled = (x: unknown): boolean => typeof x === "string" && x.trim() !== "";

/** The model a row's generator names, when the policy knows it. */
export function modelOf(policy: LicencePolicy, generator: string | undefined): ModelLicence | undefined {
  return generator !== undefined && Object.hasOwn(policy.models, generator) ? policy.models[generator] : undefined;
}

/** Whether an allowed row's licence fits its kind, its source and its generator. */
export function licenceFits(row: LicenseRow, policy: LicencePolicy): boolean {
  const model = modelOf(policy, row.generator);
  if (row.kind === "music" && model && row.license === model.licence) return true;
  if (!Object.hasOwn(policy.byKind, row.kind) || !policy.byKind[row.kind].includes(row.license)) return false;
  if (row.license === "generated") return filled(row.generator);
  if (row.license === "PDM-1.0") return filled(row.sourceUrl) && filled(row.verification);
  return filled(row.sourceUrl) && !(model && !model.cc0Verified);
}
