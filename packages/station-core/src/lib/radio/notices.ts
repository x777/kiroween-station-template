// Failure notices (retro-radio-ui Req 7.5 to 7.7, 8.1 to 8.4; station-template Req 9.4): the only module that builds
// listener-visible failure messages. The failure codes and their priority stay in the core; the words come from
// skin.copy.notices of the station config (station-template task 9.10), which gives every code an opening in the
// station's voice and a plain sentence naming the cause and the next action. The names keep their retro-radio-ui
// form (HAUNTED_CODES, hauntedMessage, hauntedText), so the legacy tests import what they always did.
export { HAUNTED_MESSAGE_MAX } from "./constants";

export type HauntedCode =
  | "audio-blocked"
  | "empty-frequency"
  | "dead-air"
  | "no-legal-audio"
  | "clock-degraded"
  | "request-network"
  | "request-retry-later"
  | "request-not-found"
  | "unknown";

export const HAUNTED_CODES: readonly HauntedCode[] = [
  "audio-blocked",
  "empty-frequency",
  "dead-air",
  "no-legal-audio",
  "clock-degraded",
  "request-network",
  "request-retry-later",
  "request-not-found",
  "unknown",
];

export interface HauntedMessage {
  code: HauntedCode;
  opening: string;
  plain: string;
}

/** skin.copy.notices: the opening and plain sentence of each failure code (the Config_Validator requires all nine). */
export type NoticeTexts = Readonly<Record<string, { opening: string; plain: string }>>;

const wordsOf = (code: string, notices: NoticeTexts) => (Object.hasOwn(notices, code) ? notices[code] : undefined);

/** The notice for a code in the station's words; a code without words reads as `unknown`, as the catalog always did. */
export function hauntedMessage(code: HauntedCode, notices: NoticeTexts): HauntedMessage {
  const own = wordsOf(code, notices);
  const words = own ?? wordsOf("unknown", notices) ?? { opening: "", plain: "" };
  return Object.freeze({ code: own ? code : "unknown", opening: words.opening, plain: words.plain });
}

/** The notice as one line: opening, then the plain sentence. */
export function hauntedText(code: HauntedCode, notices: NoticeTexts): string {
  const msg = hauntedMessage(code, notices);
  return `${msg.opening} ${msg.plain}`;
}

export interface ConditionFlags {
  unknown?: boolean;
  audioBlocked?: boolean;
  noLegalAudio?: boolean;
  deadAir?: boolean;
  emptyFrequency?: boolean;
  clockDegraded?: boolean;
}

/**
 * Highest-priority active condition for the shared notice:
 * unknown > audio-blocked > no-legal-audio > dead-air > empty-frequency > clock-degraded.
 * Request conditions are shown inside the Request_Slip instead.
 */
export function activeCondition(f: ConditionFlags): HauntedCode | undefined {
  if (f.unknown) return "unknown";
  if (f.audioBlocked) return "audio-blocked";
  if (f.noLegalAudio) return "no-legal-audio";
  if (f.deadAir) return "dead-air";
  if (f.emptyFrequency) return "empty-frequency";
  if (f.clockDegraded) return "clock-degraded";
  return undefined;
}
