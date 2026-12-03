// Dial quantization, keyboard steps, drag and lock-on (Req 2.1 to 2.3, 3.1 to 3.7), for any station's dial
// (station-template task 9.7; Req 3.2, 9.3). Every function takes the station's DialSpec: positions are integers in the
// band unit (kHz on AM, tenths of a MHz on FM), so stepping stays exact. The core holds no band, range or station
// frequency; they come from `dial` of the station config, and only the page step has a core default.
import { DIAL_PAGE_TENTHS } from "./constants";

/** A dial position: an integer in the band unit, between the spec's min and max. */
export type Tenths = number;
export type DialKey = "ArrowUp" | "ArrowRight" | "ArrowDown" | "ArrowLeft" | "PageUp" | "PageDown" | "Home" | "End";
export type DialBand = "AM" | "FM";

/** A station's dial in integer band units: kHz on AM, tenths of a MHz on FM. */
export interface DialSpec {
  band: DialBand;
  min: number;
  max: number;
  /** Fine step (arrow keys). */
  step: number;
  /** Coarse step (Page Up and Page Down), a multiple of step. */
  page: number;
  /** The station's own frequency. */
  station: number;
  /** Lock-on range: the station is heard within this distance of its frequency. */
  lockOnHalfWidth: number;
}

/** The `dial` of a station config, whose page step may be left out. */
export type DialConfigLike = Omit<DialSpec, "page"> & { page?: number };

const DIAL_KEYS: readonly string[] = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Home", "End"];

/**
 * The DialSpec of a station config's `dial`. A config without a page step pages by DIAL_PAGE_TENTHS fine steps, which
 * is 1.0 MHz on an FM dial in tenths.
 */
export function dialSpecOf(dial: DialConfigLike): DialSpec {
  return {
    band: dial.band,
    min: dial.min,
    max: dial.max,
    step: dial.step,
    page: dial.page ?? DIAL_PAGE_TENTHS * dial.step,
    station: dial.station,
    lockOnHalfWidth: dial.lockOnHalfWidth,
  };
}

/** Units per display unit: tenths per MHz on FM, kHz per kHz on AM. */
const unitsPerDisplay = (spec: DialSpec) => (spec.band === "FM" ? 10 : 1);

/** The display unit of a band: "MHz" on FM, "kHz" on AM. A station may name its own, such as "kc". */
export function defaultDialUnit(band: DialBand): string {
  return band === "FM" ? "MHz" : "kHz";
}

/**
 * The nearest dial position: rounded onto the step grid from min and clamped to the band. Non-finite input maps to
 * the station frequency.
 */
export function clampTenths(t: number, spec: DialSpec): Tenths {
  if (typeof t !== "number" || !Number.isFinite(t)) return spec.station;
  const r = spec.min + Math.round((t - spec.min) / spec.step) * spec.step;
  return r < spec.min ? spec.min : r > spec.max ? spec.max : r;
}

/** A display value (MHz on FM, kHz on AM) to the nearest dial position, clamped (Req 2.1). */
export function quantizeMhz(value: number, spec: DialSpec): Tenths {
  if (typeof value !== "number" || !Number.isFinite(value)) return spec.station;
  return clampTenths(value * unitsPerDisplay(spec), spec);
}

export function isDialKey(key: string): key is DialKey {
  return DIAL_KEYS.includes(key);
}

/** One keyboard step, clamped (Req 3.2 to 3.5). */
export function stepDial(t: Tenths, key: DialKey, spec: DialSpec): Tenths {
  const v = clampTenths(t, spec);
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return clampTenths(v + spec.step, spec);
    case "ArrowDown":
    case "ArrowLeft":
      return clampTenths(v - spec.step, spec);
    case "PageUp":
      return clampTenths(v + spec.page, spec);
    case "PageDown":
      return clampTenths(v - spec.page, spec);
    case "Home":
      return spec.min;
    case "End":
      return spec.max;
    default:
      return v;
  }
}

/** Pointer drag in proportion to movement, `pxPerTenth` pixels per band unit (Req 2.2). */
export function dragDial(start: Tenths, deltaPx: number, pxPerTenth: number, spec: DialSpec): Tenths {
  const s = clampTenths(start, spec);
  if (!Number.isFinite(deltaPx) || !Number.isFinite(pxPerTenth) || pxPerTenth <= 0) return s;
  const delta = Math.round(deltaPx / pxPerTenth);
  return Number.isFinite(delta) ? clampTenths(s + delta, spec) : s;
}

/** Inside the Lock_On_Range (Req 2.3). */
export function isLockedOn(t: Tenths, spec: DialSpec): boolean {
  return Math.abs(clampTenths(t, spec) - spec.station) <= spec.lockOnHalfWidth;
}

/** The number on the dial: "96.6" on FM (integer maths, so no float artefacts), "1200" on AM. */
export function frequencyValue(t: Tenths, spec: DialSpec): string {
  const v = clampTenths(t, spec);
  return spec.band === "FM" ? `${Math.floor(v / 10)}.${v % 10}` : String(v);
}

/** "96.6 MHz" on FM, "1200 kHz" (or the station's own unit, such as "1200 kc") on AM (Req 2.2). */
export function formatFrequency(t: Tenths, spec: DialSpec, unit: string = defaultDialUnit(spec.band)): string {
  return `${frequencyValue(t, spec)} ${unit}`;
}

/**
 * The dial position a formatted frequency names, with or without its unit; undefined for text that is not a frequency
 * of this band. The inverse of formatFrequency for every position of the dial.
 */
export function parseFrequency(text: string, spec: DialSpec): Tenths | undefined {
  const m = (spec.band === "FM" ? /^\s*(\d+)\.(\d)(?:\s+\S+)?\s*$/ : /^\s*(\d+)(?:\s+\S+)?\s*$/).exec(text);
  if (!m) return undefined;
  const t = spec.band === "FM" ? Number(m[1]) * 10 + Number(m[2]) : Number(m[1]);
  return Number.isSafeInteger(t) && t >= spec.min && t <= spec.max ? t : undefined;
}

/** Slider value text: the frequency and whether the dial is on the station, by name (Req 3.1). Off the station it reads `staticText`. */
export function dialValueText(t: Tenths, spec: DialSpec, stationName: string, unit?: string, staticText = "static"): string {
  return `${formatFrequency(t, spec, unit)}, ${isLockedOn(t, spec) ? stationName : staticText}`;
}

/** The display value for aria-valuenow: MHz on FM, kHz on AM. */
export function tenthsToMhz(t: Tenths, spec: DialSpec): number {
  return clampTenths(t, spec) / unitsPerDisplay(spec);
}

/** A step as the dial's help text says it: "0.1 MHz" or "1 MHz" on FM, "10 kHz" on AM. */
export function stepText(units: number, spec: DialSpec, unit: string = defaultDialUnit(spec.band)): string {
  return `${units / unitsPerDisplay(spec)} ${unit}`;
}

export interface DialTick {
  /** Position of the tick, on the dial's range. */
  at: Tenths;
  /** The number printed under a major tick. */
  label?: string;
}

const NICE = [1, 2, 5];
const MAX_TICKS = 25;
const TICKS_PER_LABEL = 4;

/**
 * The printed scale of a dial: ticks at a round interval that gives at most 25 of them across the band, and a number
 * under every fourth interval's multiple. On the legacy FM dial (87.5 to 108.0 MHz) that is a tick every 1 MHz from 88
 * and a number every 4 MHz (88, 92, ... 108).
 */
export function dialScale(spec: DialSpec): DialTick[] {
  const span = spec.max - spec.min;
  if (!(span > 0)) return [];
  let interval = 1;
  for (let magnitude = 1; ; magnitude *= 10) {
    const nice = NICE.map((n) => n * magnitude).find((n) => span / n <= MAX_TICKS);
    if (nice !== undefined) {
      interval = nice;
      break;
    }
  }
  const labelEvery = interval * TICKS_PER_LABEL;
  const ticks: DialTick[] = [];
  for (let at = Math.ceil(spec.min / interval) * interval; at <= spec.max; at += interval) {
    ticks.push(at % labelEvery === 0 ? { at, label: String(at / unitsPerDisplay(spec)) } : { at });
  }
  return ticks;
}
