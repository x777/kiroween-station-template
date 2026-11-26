// Haunted_Message_Catalog (Req 7.5 to 7.7, 8.1 to 8.4): the only module that defines listener-visible
// failure messages. Each has a spooky opening and a plain sentence naming the cause and the next action.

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

const m = (code: HauntedCode, opening: string, plain: string): HauntedMessage => Object.freeze({ code, opening, plain });

export const HAUNTED_MESSAGES: Readonly<Record<HauntedCode, HauntedMessage>> = Object.freeze({
  "audio-blocked": m("audio-blocked", "The speaker is holding its breath.", "Your browser kept the sound off. Press Tune in again to let it out."),
  "empty-frequency": m("empty-frequency", "Only the wind lives on this frequency.", "Nothing broadcasts here. Turn the dial back, or press Back to Godwoken Air."),
  "dead-air": m("dead-air", "Something swallowed the signal.", "The station went quiet on this radio. It is trying again by itself every few seconds."),
  "no-legal-audio": m("no-legal-audio", "The record shelf is bare for a moment.", "No playable record is ready, so the station holds still. The next item will try soon."),
  "clock-degraded": m(
    "clock-degraded",
    "The station clock lost its tick.",
    "Your radio is keeping its own time and may run a little early or late. It will resync on its own.",
  ),
  "request-network": m("request-network", "Your slip blew away in the night wind.", "It did not reach the station. Check your connection and send it again."),
  "request-retry-later": m(
    "request-retry-later",
    "The request board is crowded with ghosts.",
    "The line is busy for a moment. Your slip is still here, so send it again shortly.",
  ),
  "request-not-found": m("request-not-found", "That slip has vanished from the board.", "The station no longer has this request. Fill in a new slip if you like."),
  unknown: m("unknown", "Something rattled loose inside the cabinet.", "The radio hit a fault it did not expect. Press Retune to start it again."),
});

export function hauntedMessage(code: HauntedCode): HauntedMessage {
  return HAUNTED_MESSAGES[code] ?? HAUNTED_MESSAGES.unknown;
}

export function hauntedText(code: HauntedCode): string {
  const msg = hauntedMessage(code);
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
