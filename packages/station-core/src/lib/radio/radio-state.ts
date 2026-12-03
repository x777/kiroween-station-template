// Radio_State, On_Air_Lamp and audio decisions (Req 1.3, 1.5, 2.6, 4.1, 4.2, 5.1 to 5.5, 7.4).
import { DEAD_AIR_BOUND_MS } from "../scheduler/constants";
import { JOINING_BOUND_MS } from "./constants";
import { isLockedOn, type DialSpec, type Tenths } from "./dial";

export type RadioState = "off" | "static" | "joining" | "on-air" | "dead-air";

export interface SessionSnapshot {
  /** Tuned_In_Session active. */
  sessionActive: boolean;
  dial: Tenths;
  /** The station's dial, which decides whether the position is locked on (station-template task 9.7). */
  dialSpec: DialSpec;
  /** Monotonic device reading; measures local bounds only, never decides what is on air. */
  nowMs: number;
  /** When the dial entered the Lock_On_Range in this session. */
  lockedSinceMs?: number;
  /** Station element playing, or speech speaking, right now. */
  audible: boolean;
  /** Last instant `audible` was true since lockedSinceMs. */
  lastAudibleMs?: number;
}

export interface Lamp {
  lit: boolean;
  label: "ON AIR" | "OFF AIR" | "TUNING…";
}

export interface AudioDecision {
  stationAudio: boolean;
  staticNoise: boolean;
}

/** Audible now, or within the dead-air grace window after the last audible instant. */
export function stationOutputActive(s: SessionSnapshot): boolean {
  if (s.audible) return true;
  return s.lastAudibleMs !== undefined && s.nowMs - s.lastAudibleMs <= DEAD_AIR_BOUND_MS;
}

export function deriveRadioState(s: SessionSnapshot): RadioState {
  if (!s.sessionActive) return "off";
  if (!isLockedOn(s.dial, s.dialSpec)) return "static";
  if (stationOutputActive(s)) return "on-air";
  if (s.lastAudibleMs === undefined && s.lockedSinceMs !== undefined && s.nowMs - s.lockedSinceMs <= JOINING_BOUND_MS) return "joining";
  return "dead-air";
}

export function audioDecision(s: SessionSnapshot): AudioDecision {
  const stationAudio = s.sessionActive && isLockedOn(s.dial, s.dialSpec);
  const state = deriveRadioState(s);
  const staticNoise = s.sessionActive && (!stationAudio || state === "joining" || state === "dead-air");
  return { stationAudio, staticNoise };
}

export function lampOf(state: RadioState): Lamp {
  if (state === "on-air") return { lit: true, label: "ON AIR" };
  if (state === "joining") return { lit: false, label: "TUNING…" };
  return { lit: false, label: "OFF AIR" };
}

/** data-lamp attribute value. */
export function lampAttr(state: RadioState): "on" | "off" | "tuning" {
  return state === "on-air" ? "on" : state === "joining" ? "tuning" : "off";
}
