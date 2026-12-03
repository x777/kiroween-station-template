// Honest now-playing text (Req 1.8, 2.9, 6.3 to 6.9, 6.12, 14.6). Text is taken only from the
// Schedule_Item (titles and artists the scheduler copied from the License_Manifest), the persona
// display names, and fixed station copy. Anything that looks like a path, id or number run is dropped.
import type { BlockId, LegacyBlockId, NowPlaying, ScheduleItem } from "../scheduler/types";
import { STATION_DISPLAY_NAME } from "./constants";
import { hauntedText } from "./haunted-messages";
import type { RadioState } from "./radio-state";

export interface NowPlayingText {
  primary: string;
  secondary?: string;
}

export interface TextContext {
  /** personaId → displayName from content/personas. */
  personaNames: Readonly<Record<string, string>>;
}

export const JOINING_TEXT = "Joining the broadcast…";
export const UNKNOWN_TRACK_TEXT = "A record from the station library";
export const STATION_BREAK_TEXT = "Godwoken Air, station break";
export const UNKNOWN_HOST_TEXT = "Your host";
export const FADING_SUFFIX = " fading out";
export const WAITING_TEXT = "Godwoken Air is waiting on the dial.";

const BLOCK_NAME: Readonly<Record<LegacyBlockId, string>> = { evening: "the evening show", "late-night": "the late-night show" };

/**
 * The show name of any block id. A block the legacy table does not name reads the evening show, as the two-block
 * engine did; station-template task 9.11 takes show names from blocks[].name of the station config.
 */
export function showNameFor(blockId: BlockId): string {
  return blockId === "late-night" ? BLOCK_NAME["late-night"] : BLOCK_NAME.evening;
}

const PATH_FRAGMENT = /public\/|\/audio\/|\.wav|\.mp3|\.json|:\/\//i;
const DIGIT_RUN = /\d{4,}/;

/** A license-manifest field (title, artist) is usable when non-empty and not path-like. */
function cleanField(s: string | undefined): string | undefined {
  if (typeof s !== "string") return undefined;
  const t = s.trim();
  return t === "" || PATH_FRAGMENT.test(t) ? undefined : t;
}

/** Free text (stored request reads, persona names) must also carry no long digit runs (ids, ms values). */
export function sanitize(s: string | undefined): string | undefined {
  const t = cleanField(s);
  return t === undefined || DIGIT_RUN.test(t) ? undefined : t;
}

function hostName(personaId: string | undefined, ctx: TextContext): string | undefined {
  if (personaId === undefined || !Object.hasOwn(ctx.personaNames, personaId)) return undefined;
  return sanitize(ctx.personaNames[personaId]);
}

function musicText(item: ScheduleItem): string {
  const title = cleanField(item.title);
  const artist = cleanField(item.artist);
  return `${title ?? UNKNOWN_TRACK_TEXT}${artist ? ` — ${artist}` : ""}`;
}

/** Text for one Schedule_Item. `previous` is used only for silence items (Req 6.8). */
export function itemText(item: ScheduleItem, ctx: TextContext, previous?: ScheduleItem): NowPlayingText {
  switch (item.type) {
    case "music":
      return { primary: musicText(item) };
    case "dj": {
      const primary = `${hostName(item.personaId, ctx) ?? UNKNOWN_HOST_TEXT} on the mic`;
      const isRequestRead = typeof item.segmentId === "string" && item.segmentId.startsWith("request-");
      const read = isRequestRead ? sanitize(item.speechText) : undefined;
      return read ? { primary, secondary: read } : { primary };
    }
    case "ident":
    case "bed":
      return { primary: STATION_BREAK_TEXT };
    case "silence":
    default: {
      const before = previous && previous.type !== "silence" ? itemText(previous, ctx).primary : STATION_DISPLAY_NAME;
      return { primary: `${before}${FADING_SUFFIX}` };
    }
  }
}

/** While off: what the Tune in button will play (Req 1.8). */
export function offAirLine(np: NowPlaying | undefined, ctx: TextContext): string {
  if (!np) return WAITING_TEXT;
  const block = showNameFor(np.blockId);
  const host = hostName(np.personaId ?? np.item.personaId, ctx) ?? "your host";
  return `Now on ${STATION_DISPLAY_NAME}: ${block} with ${host}.`;
}

export function nowPlayingText(state: RadioState, np: NowPlaying | undefined, previous: ScheduleItem | undefined, ctx: TextContext): NowPlayingText {
  switch (state) {
    case "off":
      return { primary: offAirLine(np, ctx) };
    case "static":
      return { primary: hauntedText("empty-frequency") };
    case "joining":
      return { primary: JOINING_TEXT };
    default:
      return np ? itemText(np.item, ctx, previous) : { primary: STATION_DISPLAY_NAME };
  }
}
