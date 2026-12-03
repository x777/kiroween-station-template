"use client";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { DIAL_MAX_MHZ, DIAL_MAX_TENTHS, DIAL_MIN_MHZ, DIAL_MIN_TENTHS, STATION_FREQUENCY_TENTHS } from "../../lib/radio/constants";
import { dialValueText, dragDial, formatFrequency, isDialKey, isLockedOn, stepDial, tenthsToMhz, type Tenths } from "../../lib/radio/dial";

const SPAN = DIAL_MAX_TENTHS - DIAL_MIN_TENTHS;
const pct = (t: number) => ((t - DIAL_MIN_TENTHS) / SPAN) * 100;
const MAJOR = Array.from({ length: 21 }, (_, i) => 880 + i * 10); // 88 … 108 MHz
const LABELLED = new Set([880, 920, 960, 1000, 1040, 1080]);

/** WAI-ARIA APG slider with pointer drag (Req 2.2, 2.7, 2.8, 3.1 to 3.8). */
export function TuningDial({ value, onChange }: { value: Tenths; onChange: (t: Tenths) => void }) {
  const drag = useRef<{ x: number; start: Tenths; pxPerTenth: number } | null>(null);
  const locked = isLockedOn(value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isDialKey(e.key)) return;
    e.preventDefault();
    onChange(stepDial(value, e.key));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, start: value, pxPerTenth: Math.max(0.5, rect.width / SPAN) };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = dragDial(d.start, e.clientX - d.x, d.pxPerTenth);
    if (next !== value) onChange(next);
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <section className="dial" aria-label="Tuning" data-frequency={formatFrequency(value).replace(" MHz", "")} data-locked={locked ? "true" : "false"}>
      <div className="dial__readout" aria-hidden="true">
        <span className="dial__freq">{formatFrequency(value)}</span>
        <span className="dial__station">{locked ? "Godwoken Air" : "static"}</span>
      </div>
      <div
        className="dial__track"
        role="slider"
        tabIndex={0}
        aria-label="Tuning dial"
        aria-valuemin={DIAL_MIN_MHZ}
        aria-valuemax={DIAL_MAX_MHZ}
        aria-valuenow={tenthsToMhz(value)}
        aria-valuetext={dialValueText(value)}
        aria-describedby="dial-help"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="dial__scale" aria-hidden="true">
          {MAJOR.map((t) => (
            <span key={t} className={`dial__tick${LABELLED.has(t) ? " dial__tick--major" : ""}`} style={{ left: `${pct(t)}%` }}>
              {LABELLED.has(t) ? <span className="dial__num">{t / 10}</span> : null}
            </span>
          ))}
          <span className="dial__mark" style={{ left: `${pct(STATION_FREQUENCY_TENTHS)}%` }}>
            <span className="dial__mark-label">Godwoken Air</span>
          </span>
          <span className="dial__needle" style={{ left: `${pct(value)}%` }} />
        </div>
      </div>
      <p id="dial-help" className="dial__help">
        Arrow keys tune by 0.1 MHz. Page Up and Page Down by 1 MHz. Home and End jump to the ends.
      </p>
      <button type="button" className="btn dial__home" onClick={() => onChange(STATION_FREQUENCY_TENTHS)}>
        Back to Godwoken Air
      </button>
    </section>
  );
}
