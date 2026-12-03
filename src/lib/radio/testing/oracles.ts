// Independent reference for the now-playing text table (Property 3). Deliberately not shared with
// the implementation: written from the design table, with its own safety checks.
import type { NowPlaying, ScheduleItem } from "@station/core/lib/scheduler/types";

const looksLikePath = (s: string) => ["public/", "/audio/", ".wav", ".mp3", ".json", "://"].some((f) => s.toLowerCase().includes(f));
const hasLongNumber = (s: string) => /[0-9]{4}/.test(s);

function field(s: string | undefined): string | null {
  if (s === undefined) return null;
  const t = s.trim();
  if (t.length === 0 || looksLikePath(t)) return null;
  return t;
}
function freeText(s: string | undefined): string | null {
  const t = field(s);
  return t !== null && !hasLongNumber(t) ? t : null;
}

function host(personaId: string | undefined, names: Record<string, string>): string | null {
  if (personaId === undefined || !(personaId in names)) return null;
  return freeText(names[personaId]);
}

export interface RefText {
  primary: string;
  secondary?: string;
}

export function refItemText(item: ScheduleItem, names: Record<string, string>, previous?: ScheduleItem): RefText {
  if (item.type === "music") {
    const title = field(item.title) ?? "A record from the station library";
    const artist = field(item.artist);
    return { primary: artist === null ? title : title + " — " + artist };
  }
  if (item.type === "dj") {
    const primary = (host(item.personaId, names) ?? "Your host") + " on the mic";
    if (item.segmentId?.startsWith("request-")) {
      const read = freeText(item.speechText);
      if (read !== null) return { primary, secondary: read };
    }
    return { primary };
  }
  if (item.type === "ident" || item.type === "bed") return { primary: "Godwoken Air, station break" };
  const before = previous ? refItemText(previous, names).primary : "Godwoken Air";
  return { primary: before + " fading out" };
}

export function refText(state: string, np: NowPlaying, previous: ScheduleItem | undefined, names: Record<string, string>): RefText {
  if (state === "joining") return { primary: "Joining the broadcast…" };
  if (state === "static") return { primary: "Only the wind lives on this frequency. Nothing broadcasts here. Turn the dial back, or press Back to Godwoken Air." };
  if (state === "off") {
    const block = np.blockId === "late-night" ? "the late-night show" : "the evening show";
    return { primary: `Now on Godwoken Air: ${block} with ${host(np.personaId ?? np.item.personaId, names) ?? "your host"}.` };
  }
  return refItemText(np.item, names, previous);
}

/** The reference previous item: last non-silence item ending at or before the current start. */
export function refPrevious(items: readonly ScheduleItem[], startMs: number): ScheduleItem | undefined {
  let found: ScheduleItem | undefined;
  for (const it of items) if (it.endMs <= startMs && it.type !== "silence") found = it;
  return found;
}
