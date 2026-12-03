// The persona merge (station-template design, "Personas and Voice_Rules"; Req 3.5, 7.1). A station keeps a host in two
// places: the PersonaConfig of its station.config.ts (display name, character, prompt style, voice) and the lines file
// of its content (fallbackLines and requestRead). This builds exactly the persona JSON that parsePersona validates, so
// parsePersona, checkPersonas and buildCopyPrompt stay unchanged and the DJ core never learns the persona was split.
// Pure; createStation, the generation scripts and the test helpers all merge through it.
import type { PersonaConfig } from "./schema";

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const get = (o: unknown, key: string): unknown => (isObj(o) && Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);

/**
 * The persona JSON parsePersona validates, merged from the config (id, displayName, character as tone, promptStyle,
 * voice) and the persona's lines file (fallbackLines, requestRead and the optional lineTemplates of kinds that read
 * owner-verified lines), for the block the persona hosts. The keys come in
 * the order of the persona files from before the split.
 */
export function personaJson(persona: PersonaConfig, lines: unknown, blockId: string): Record<string, unknown> {
  const voices: Record<string, string> = {};
  if (persona.voice.piper !== undefined) voices.piper = persona.voice.piper;
  if (persona.voice.cloudflare !== undefined) voices.cloudflare = persona.voice.cloudflare;
  if (persona.voice.kokoro !== undefined) voices.kokoro = persona.voice.kokoro;
  const lineTemplates = get(lines, "lineTemplates");
  return {
    personaId: persona.id,
    blockId,
    displayName: persona.displayName,
    tone: persona.character,
    styleRules: [...persona.promptStyle.styleRules],
    maxWords: persona.promptStyle.maxWords,
    fallbackLines: get(lines, "fallbackLines"),
    requestRead: get(lines, "requestRead"),
    voices,
    ...(lineTemplates !== undefined ? { lineTemplates } : {}),
  };
}
