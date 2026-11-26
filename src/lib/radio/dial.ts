// Dial quantization, keyboard steps, drag and lock-on (Req 2.1 to 2.3, 3.1 to 3.7).
import {
  DIAL_MAX_TENTHS,
  DIAL_MIN_TENTHS,
  DIAL_PAGE_TENTHS,
  DIAL_STEP_TENTHS,
  LOCK_ON_HALF_WIDTH_TENTHS,
  STATION_DISPLAY_NAME,
  STATION_FREQUENCY_TENTHS,
} from "./constants";

/** Integer in [DIAL_MIN_TENTHS, DIAL_MAX_TENTHS]. */
export type Tenths = number;
export type DialKey = "ArrowUp" | "ArrowRight" | "ArrowDown" | "ArrowLeft" | "PageUp" | "PageDown" | "Home" | "End";

const DIAL_KEYS: readonly string[] = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Home", "End"];

/** Round to an integer and clamp to the dial range; non-finite input maps to the station frequency. */
export function clampTenths(t: number): Tenths {
  if (typeof t !== "number" || !Number.isFinite(t)) return STATION_FREQUENCY_TENTHS;
  const r = Math.round(t);
  return r < DIAL_MIN_TENTHS ? DIAL_MIN_TENTHS : r > DIAL_MAX_TENTHS ? DIAL_MAX_TENTHS : r;
}

/** MHz to the nearest tenth, clamped (Req 2.1). */
export function quantizeMhz(mhz: number): Tenths {
  if (typeof mhz !== "number" || !Number.isFinite(mhz)) return STATION_FREQUENCY_TENTHS;
  return clampTenths(mhz * 10);
}

export function isDialKey(key: string): key is DialKey {
  return DIAL_KEYS.includes(key);
}

/** One keyboard step, clamped (Req 3.2 to 3.5). */
export function stepDial(t: Tenths, key: DialKey): Tenths {
  const v = clampTenths(t);
  switch (key) {
    case "ArrowUp":
    case "ArrowRight":
      return clampTenths(v + DIAL_STEP_TENTHS);
    case "ArrowDown":
    case "ArrowLeft":
      return clampTenths(v - DIAL_STEP_TENTHS);
    case "PageUp":
      return clampTenths(v + DIAL_PAGE_TENTHS);
    case "PageDown":
      return clampTenths(v - DIAL_PAGE_TENTHS);
    case "Home":
      return DIAL_MIN_TENTHS;
    case "End":
      return DIAL_MAX_TENTHS;
    default:
      return v;
  }
}

/** Pointer drag in proportion to movement (Req 2.2). */
export function dragDial(start: Tenths, deltaPx: number, pxPerTenth: number): Tenths {
  const s = clampTenths(start);
  if (!Number.isFinite(deltaPx) || !Number.isFinite(pxPerTenth) || pxPerTenth <= 0) return s;
  const delta = Math.round(deltaPx / pxPerTenth);
  return Number.isFinite(delta) ? clampTenths(s + delta) : s;
}

/** Inside the Lock_On_Range (Req 2.3). */
export function isLockedOn(t: Tenths): boolean {
  return Math.abs(clampTenths(t) - STATION_FREQUENCY_TENTHS) <= LOCK_ON_HALF_WIDTH_TENTHS;
}

/** "96.6 MHz": one decimal and the unit (Req 2.2). Integer maths, so no float artefacts. */
export function formatFrequency(t: Tenths): string {
  const v = clampTenths(t);
  return `${Math.floor(v / 10)}.${v % 10} MHz`;
}

/** Slider value text: frequency and whether the dial is on the station (Req 3.1). */
export function dialValueText(t: Tenths): string {
  return `${formatFrequency(t)}, ${isLockedOn(t) ? STATION_DISPLAY_NAME : "static"}`;
}

/** MHz value for aria-valuenow. */
export function tenthsToMhz(t: Tenths): number {
  return clampTenths(t) / 10;
}
