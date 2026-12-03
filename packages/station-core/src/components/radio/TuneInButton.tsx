"use client";

/**
 * The largest control. Calls tuneIn directly in onClick so audio starts inside the gesture (Req 1.2, 1.4).
 * `stationFrequency` is the number on the station's own dial, such as "96.6" (station-template task 9.7).
 */
export function TuneInButton({ onTuneIn, active, stationFrequency }: { onTuneIn: () => void; active: boolean; stationFrequency: string }) {
  return (
    <button type="button" className={`tune-in${active ? " tune-in--active" : ""}`} onClick={onTuneIn}>
      <span className="tune-in__label">Tune in</span>
      <span className="tune-in__hint" aria-hidden="true">
        {active ? `back to ${stationFrequency}` : "one press, the station finds you"}
      </span>
    </button>
  );
}
