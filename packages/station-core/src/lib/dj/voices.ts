// Voice_Registry (Req 6.4, 6.6).
import type { VoiceEntry, VoiceProvider, VoiceRegistry } from "./types";

export type VoiceRegistryResult = { ok: true; value: VoiceRegistry } | { ok: false; errors: string[] };

const PROVIDERS: readonly VoiceProvider[] = ["cloudflare", "piper", "kokoro"];
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

export function parseVoiceRegistry(json: unknown): VoiceRegistryResult {
  if (!isObj(json) || !Array.isArray(json.voices)) return { ok: false, errors: ["voices: must be an object with a `voices` array"] };
  const errors: string[] = [];
  const voices: VoiceEntry[] = [];
  json.voices.forEach((v, i) => {
    const where = `voices[${i}]`;
    if (!isObj(v)) return void errors.push(`${where}: must be an object`);
    const before = errors.length;
    if (!PROVIDERS.includes(v.provider as VoiceProvider)) errors.push(`${where}.provider: must be one of ${PROVIDERS.join(", ")}`);
    for (const k of ["voiceId", "licenseName", "licenseUrl"]) if (typeof v[k] !== "string") errors.push(`${where}.${k}: must be a string`);
    if (typeof v.voiceId === "string" && v.voiceId.trim() === "") errors.push(`${where}.voiceId: must not be empty`);
    if (typeof v.publicUseAllowed !== "boolean") errors.push(`${where}.publicUseAllowed: must be a boolean`);
    if (v.synthetic !== true) errors.push(`${where}.synthetic: must be true (no clones of real, identifiable people)`);
    if (v.notes !== undefined && typeof v.notes !== "string") errors.push(`${where}.notes: must be a string`);
    if (errors.length > before) return;
    voices.push({
      provider: v.provider as VoiceProvider,
      voiceId: v.voiceId as string,
      licenseName: v.licenseName as string,
      licenseUrl: v.licenseUrl as string,
      publicUseAllowed: v.publicUseAllowed as boolean,
      synthetic: true,
      ...(typeof v.notes === "string" ? { notes: v.notes } : {}),
    });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: { voices } };
}

/** The usable registry entry for a provider and voice id, if any. */
export function allowedVoice(registry: VoiceRegistry, provider: string, voiceId: string | undefined): VoiceEntry | undefined {
  if (!voiceId) return undefined;
  return registry.voices.find(
    (v) =>
      v.provider === provider &&
      v.voiceId === voiceId &&
      v.publicUseAllowed === true &&
      v.synthetic === true &&
      v.licenseName.trim() !== "" &&
      v.licenseUrl.trim() !== "",
  );
}

/** True only for an entry with publicUseAllowed, a license name and a license URL (Req 6.4). */
export function isVoiceAllowed(registry: VoiceRegistry, provider: string, voiceId: string | undefined): boolean {
  return allowedVoice(registry, provider, voiceId) !== undefined;
}
