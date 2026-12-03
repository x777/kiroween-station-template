"use client";

/** Toggle button: off stops all audio, on tunes in at the current dial value (Req 4.3, 4.4). */
export function PowerSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="power" aria-pressed={on} onClick={onToggle}>
      <span className="power__knob" aria-hidden="true" />
      <span className="power__label">Power</span>
      <span className="power__state">{on ? "On" : "Off"}</span>
    </button>
  );
}
