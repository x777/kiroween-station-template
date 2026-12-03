"use client";
import { debugClockEnabled } from "../../lib/radio/debug-clock";

/** Build-time flag: inlined by Next.js, so production builds with "false" render nothing (Req 13.3). */
export const DEBUG_CLOCK = debugClockEnabled(process.env.NEXT_PUBLIC_DEBUG_CLOCK);

/** Preview-only control (Req 13.1). Shows the offset in minutes, which is allowed inside this control (Req 14.6). */
export function PreviewClock({ offsetMs, onJump, onReset }: { offsetMs: number; onJump: () => void; onReset: () => void }) {
  if (!DEBUG_CLOCK) return null;
  const minutes = Math.round(offsetMs / 60_000);
  return (
    <fieldset className="preview-clock">
      <legend>Preview clock</legend>
      <p className="preview-clock__offset">{offsetMs === 0 ? "Station time" : `Station time ${minutes >= 0 ? "+" : ""}${minutes} min`}</p>
      <div className="preview-clock__buttons">
        <button type="button" className="btn" onClick={onJump}>
          Jump to late night
        </button>
        <button type="button" className="btn" onClick={onReset} disabled={offsetMs === 0}>
          Reset clock
        </button>
      </div>
    </fieldset>
  );
}
