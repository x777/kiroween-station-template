import type { RadioInitial } from "@station/core/components/radio/RadioApp";
import { offAirLine } from "@station/core/lib/radio/now-playing-text";
import { EMPTY_AIR_LOG, programAt } from "@station/core/lib/radio/program";
import { themeFlag } from "@station/core/lib/radio/theme";
import { loadRadioContent } from "@/station-content";
import { StationRadio } from "./station-radio";

// Rendered per request: the server's clock is the Time_Source itself, so the first frame already
// names the show on air (Req 1.1, 1.8). The client recomputes after its first clock sync.
export const dynamic = "force-dynamic";

/** What is on air at the server's own time, for the off-state line and the initial theme. */
function initialRadio(serverNowMs: number): RadioInitial {
  const { program, personaNames } = loadRadioContent();
  const { nowPlaying } = programAt(serverNowMs, EMPTY_AIR_LOG, new Set(), program);
  return { offAirLine: offAirLine(nowPlaying, { personaNames }), themeFlag: themeFlag(nowPlaying, true) };
}

const serverNow = () => Date.now();

export default function Home() {
  return (
    <main className="stage">
      <StationRadio initial={initialRadio(serverNow())} />
    </main>
  );
}
