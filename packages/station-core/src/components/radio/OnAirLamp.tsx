import type { Lamp } from "../../lib/radio/radio-state";

/** Lamp with shape and text, not colour alone: filled glowing disc when lit, hollow ring otherwise (Req 5.2 to 5.4). */
export function OnAirLamp({ lamp, attr }: { lamp: Lamp; attr: "on" | "off" | "tuning" }) {
  return (
    <div className="lamp" data-lamp={attr}>
      <svg className="lamp__bulb" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
        {lamp.lit ? (
          <circle cx="12" cy="12" r="9" className="lamp__fill" />
        ) : (
          <circle cx="12" cy="12" r="8" className="lamp__ring" fill="none" strokeWidth="2.5" strokeDasharray={attr === "tuning" ? "4 3" : undefined} />
        )}
      </svg>
      <span className="lamp__label" role="status">
        {lamp.label}
      </span>
    </div>
  );
}
