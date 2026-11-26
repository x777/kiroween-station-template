import { RadioApp, type RadioInitial } from "@/components/radio/RadioApp";
import { loadRadioContent } from "@/lib/radio/content";
import { offAirLine } from "@/lib/radio/now-playing-text";
import { EMPTY_AIR_LOG, programAt } from "@/lib/radio/program";
import { themeFlag } from "@/lib/radio/theme";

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
      <RadioApp initial={initialRadio(serverNow())} />
    </main>
  );
}
