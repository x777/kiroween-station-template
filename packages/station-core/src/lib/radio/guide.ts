// The listener guide's reducer (Req 9.1 to 9.4, 9.6, 9.7, 9.10). The steps, their order and the reducer stay in the
// core; the guide's name and the words of each step come from skin.copy.guide of the station config
// (station-template task 9.10).

export type GuideStep = "tune-in" | "dial" | "request";
export const GUIDE_ORDER: readonly GuideStep[] = ["tune-in", "dial", "request"];

/** skin.copy.guide: the guide's name and the text of each step (the Config_Validator requires one per GUIDE_ORDER step). */
export interface GuideCopy {
  name: string;
  steps: readonly { id: string; text: string }[];
}

/** The station's words for one step of the guide. */
export function guideStepText(guide: GuideCopy, step: GuideStep): string {
  return guide.steps.find((s) => s.id === step)?.text ?? "";
}

export type GuideEvent =
  | { type: "load"; seen: boolean }
  | { type: "tuned-in" }
  | { type: "dial-moved" }
  | { type: "request-submitted" }
  | { type: "dismiss" }
  | { type: "escape" }
  | { type: "ask-wisp" };

export interface GuideState {
  step?: GuideStep;
  seen: boolean;
}

export interface GuideResult {
  state: GuideState;
  /** True when the caller should store the Guide_Seen_Flag. */
  persistSeen: boolean;
}

export const INITIAL_GUIDE: GuideState = Object.freeze({ seen: true });

const NEXT_ON: Readonly<Record<GuideStep, GuideEvent["type"]>> = { "tune-in": "tuned-in", dial: "dial-moved", request: "request-submitted" };

const done = (): GuideResult => ({ state: { seen: true }, persistSeen: true });
const same = (s: GuideState): GuideResult => ({ state: s, persistSeen: false });

export function guideReducer(s: GuideState, e: GuideEvent): GuideResult {
  switch (e.type) {
    case "load":
      return { state: e.seen ? { seen: true } : { step: "tune-in", seen: false }, persistSeen: false };
    case "ask-wisp":
      return { state: { step: "tune-in", seen: s.seen }, persistSeen: false };
    case "dismiss":
    case "escape":
      return s.step ? done() : same(s);
    default: {
      if (!s.step || NEXT_ON[s.step] !== e.type) return same(s);
      const i = GUIDE_ORDER.indexOf(s.step);
      const next = GUIDE_ORDER[i + 1];
      return next ? { state: { step: next, seen: s.seen }, persistSeen: false } : done();
    }
  }
}
