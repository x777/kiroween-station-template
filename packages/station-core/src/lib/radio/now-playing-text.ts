// Honest now-playing text (Req 1.8, 2.9, 6.3 to 6.9, 6.12, 14.6). Text is taken only from the
// Schedule_Item (titles and artists the scheduler copied from the License_Manifest), the persona
// display names, and the station's own copy. Anything that looks like a path, id or number run is dropped.
// The station's copy is its config (station-template task 9.11): identity.name, blocks[].name and the
// skin.copy.notices words, so the text stays visible for every station (Req 9.6).
import type { BlockId, NowPlaying, ScheduleItem } from "../scheduler/types";
import { hauntedText, type NoticeTexts } from "./notices";
import type { RadioState } from "./radio-state";
import type { ShowText } from "./theme";

export interface NowPlayingText {
  primary: string;
  secondary?: string;
}

export interface TextContext {
  /** personaId → displayName from the station's personas. */
  personaNames: Readonly<Record<string, string>>;
  /** identity.name of the station config. */
  stationName: string;
  /** blockId → show name, blocks[].name of the station config. */
  showNames: Readonly<Record<string, string>>;
  /** skin.copy.notices of the station config: the static dial reads the empty-frequency notice. */
  notices: NoticeTexts;
}

export const JOINING_TEXT = "Joining the broadcast…";
export const UNKNOWN_TRACK_TEXT = "A record from the station library";
export const UNKNOWN_HOST_TEXT = "Your host";
export const FADING_SUFFIX = " fading out";
/** The show name of a block the station's grid does not name. */
export const UNKNOWN_SHOW_TEXT = "the broadcast";

/** What an ident or a bed shows: "<station>, station break". */
export const stationBreakText = (stationName: string): string => `${stationName}, station break`;
/** The off line with nothing on air yet: "<station> is waiting on the dial." */
export const waitingText = (stationName: string): string => `${stationName} is waiting on the dial.`;

/** The text context of a station's radio content: its names, show names and notice words. */
export function textContextOf(content: {
  personaNames: Readonly<Record<string, string>>;
  stationName: string;
  shows: Readonly<Record<string, ShowText>>;
  skin: { copy: { notices: NoticeTexts } };
}): TextContext {
  return {
    personaNames: content.personaNames,
    stationName: content.stationName,
    showNames: Object.fromEntries(Object.entries(content.shows).map(([blockId, show]) => [blockId, show.name])),
    notices: content.skin.copy.notices,
  };
}

/** The show name of a block: blocks[].name of the station config. */
export function showNameFor(blockId: BlockId, ctx: Pick<TextContext, "showNames">): string {
  return Object.hasOwn(ctx.showNames, blockId) ? ctx.showNames[blockId]! : UNKNOWN_SHOW_TEXT;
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
      return { primary: stationBreakText(ctx.stationName) };
    case "silence":
    default: {
      const before = previous && previous.type !== "silence" ? itemText(previous, ctx).primary : ctx.stationName;
      return { primary: `${before}${FADING_SUFFIX}` };
    }
  }
}

/** While off: what the Tune in button will play (Req 1.8). */
export function offAirLine(np: NowPlaying | undefined, ctx: TextContext): string {
  if (!np) return waitingText(ctx.stationName);
  const block = showNameFor(np.blockId, ctx);
  const host = hostName(np.personaId ?? np.item.personaId, ctx) ?? "your host";
  return `Now on ${ctx.stationName}: ${block} with ${host}.`;
}

export function nowPlayingText(state: RadioState, np: NowPlaying | undefined, previous: ScheduleItem | undefined, ctx: TextContext): NowPlayingText {
  switch (state) {
    case "off":
      return { primary: offAirLine(np, ctx) };
    case "static":
      return { primary: hauntedText("empty-frequency", ctx.notices) };
    case "joining":
      return { primary: JOINING_TEXT };
    default:
      return np ? itemText(np.item, ctx, previous) : { primary: ctx.stationName };
  }
}
