"use client";
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
  dialScale,
  dialValueText,
  dragDial,
  formatFrequency,
  frequencyValue,
  isDialKey,
  isLockedOn,
  stepDial,
  stepText,
  tenthsToMhz,
  type DialSpec,
  type Tenths,
} from "../../lib/radio/dial";

/**
 * WAI-ARIA APG slider with pointer drag (Req 2.2, 2.7, 2.8, 3.1 to 3.8), on the station's own dial: its band, range,
 * steps and frequency come from the DialSpec, so the scale and the help text follow an AM or an FM dial, printed in the
 * station's unit, such as "1200 kc" (station-template task 9.7). The visible words are skin.copy.labels of the station
 * config: backHome, dialStatic and dialHelp, each with a plain default built from the station name and the dial
 * (station-template task 9.12).
 */
export function TuningDial({
  value,
  onChange,
  spec,
  unit,
  stationName,
  labels,
}: {
  value: Tenths;
  onChange: (t: Tenths) => void;
  spec: DialSpec;
  unit: string;
  stationName: string;
  labels: Readonly<Record<string, string>>;
}) {
  const drag = useRef<{ x: number; start: Tenths; pxPerTenth: number } | null>(null);
  const locked = isLockedOn(value, spec);
  const span = spec.max - spec.min;
  const pct = (t: number) => ((t - spec.min) / span) * 100;
  const scale = useMemo(() => dialScale(spec), [spec]);
  const staticText = labels.dialStatic ?? "static";
  const helpText =
    labels.dialHelp ?? `Arrow keys tune by ${stepText(spec.step, spec, unit)}. Page Up and Page Down by ${stepText(spec.page, spec, unit)}. Home and End jump to the ends.`;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isDialKey(e.key)) return;
    e.preventDefault();
    onChange(stepDial(value, e.key, spec));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    drag.current = { x: e.clientX, start: value, pxPerTenth: Math.max(0.5, rect.width / span) };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = dragDial(d.start, e.clientX - d.x, d.pxPerTenth, spec);
    if (next !== value) onChange(next);
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <section className="dial" aria-label="Tuning" data-frequency={frequencyValue(value, spec)} data-locked={locked ? "true" : "false"}>
      <div className="dial__readout" aria-hidden="true">
        <span className="dial__freq">{formatFrequency(value, spec, unit)}</span>
        <span className="dial__station">{locked ? stationName : staticText}</span>
      </div>
      <div
        className="dial__track"
        role="slider"
        tabIndex={0}
        aria-label="Tuning dial"
        aria-valuemin={tenthsToMhz(spec.min, spec)}
        aria-valuemax={tenthsToMhz(spec.max, spec)}
        aria-valuenow={tenthsToMhz(value, spec)}
        aria-valuetext={dialValueText(value, spec, stationName, unit, staticText)}
        aria-describedby="dial-help"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="dial__scale" aria-hidden="true">
          {scale.map((tick) => (
            <span key={tick.at} className={`dial__tick${tick.label !== undefined ? " dial__tick--major" : ""}`} style={{ left: `${pct(tick.at)}%` }}>
              {tick.label !== undefined ? <span className="dial__num">{tick.label}</span> : null}
            </span>
          ))}
          <span className="dial__mark" style={{ left: `${pct(spec.station)}%` }}>
            <span className="dial__mark-label">{stationName}</span>
          </span>
          <span className="dial__needle" style={{ left: `${pct(value)}%` }} />
        </div>
      </div>
      <p id="dial-help" className="dial__help">
        {helpText}
      </p>
      <button type="button" className="btn dial__home" onClick={() => onChange(spec.station)}>
        {labels.backHome ?? `Back to ${stationName}`}
      </button>
    </section>
  );
}
