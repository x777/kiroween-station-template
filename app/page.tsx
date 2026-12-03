import type { RadioInitial } from "@station/core/components/radio/RadioApp";
import { offAirLine, textContextOf } from "@station/core/lib/radio/now-playing-text";
import { EMPTY_AIR_LOG, programAt } from "@station/core/lib/radio/program";
import { onAirLook } from "@station/core/lib/radio/theme";
import { station } from "@/station";
import { StationRadio } from "./station-radio";

// Rendered per request: the server's clock is the Time_Source itself, so the first frame already
// names the show on air (Req 1.1, 1.8). The client recomputes after its first clock sync.
export const dynamic = "force-dynamic";

/** What is on air at the server's own time: the off-state line, and the theme and show label of its block. */
function initialRadio(serverNowMs: number): RadioInitial {
  const { nowPlaying } = programAt(serverNowMs, EMPTY_AIR_LOG, new Set(), station.program);
  return { offAirLine: offAirLine(nowPlaying, textContextOf(station)), ...onAirLook(nowPlaying, true, station, station.personaNames) };
}

const serverNow = () => Date.now();

export default function Home() {
  return (
    <main className="stage">
      <StationRadio initial={initialRadio(serverNow())} />
    </main>
  );
}
