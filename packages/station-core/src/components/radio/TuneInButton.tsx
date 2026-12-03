"use client";

/** The largest control. Calls tuneIn directly in onClick so audio starts inside the gesture (Req 1.2, 1.4). */
export function TuneInButton({ onTuneIn, active }: { onTuneIn: () => void; active: boolean }) {
  return (
    <button type="button" className={`tune-in${active ? " tune-in--active" : ""}`} onClick={onTuneIn}>
      <span className="tune-in__label">Tune in</span>
      <span className="tune-in__hint" aria-hidden="true">
        {active ? "back to 96.6" : "one press, the station finds you"}
      </span>
    </button>
  );
}
