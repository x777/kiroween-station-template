// Feature: retro-radio-ui, Property 9: Guide order
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { guideReducer, type GuideEvent, type GuideState, type GuideStep } from "./guide";
import { NUM_RUNS } from "./testing/arbitraries";

const ORDER: GuideStep[] = ["tune-in", "dial", "request"];
const MATCH: Record<GuideStep, GuideEvent["type"]> = { "tune-in": "tuned-in", dial: "dial-moved", request: "request-submitted" };

const arbEvent: fc.Arbitrary<GuideEvent> = fc.oneof(
  fc.constantFrom<GuideEvent>({ type: "tuned-in" }, { type: "dial-moved" }, { type: "request-submitted" }, { type: "dismiss" }, { type: "escape" }),
  { arbitrary: fc.constant<GuideEvent>({ type: "ask-wisp" }), weight: 1 },
);

describe("guide", () => {
  it("Property 9: steps appear in order, advance only on their action, and stay hidden once seen until Ask Wisp", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(arbEvent, { maxLength: 30 }), (seen, events) => {
        let { state } = guideReducer({ seen: true }, { type: "load", seen });
        expect(state.step).toBe(seen ? undefined : "tune-in");
        let segment: GuideStep[] = state.step ? [state.step] : [];
        let hiddenSinceSeen = state.seen && !state.step;

        for (const e of events) {
          const before: GuideState = state;
          const r = guideReducer(before, e);
          state = r.state;

          if (e.type === "ask-wisp") {
            expect(state.step).toBe("tune-in");
            expect(r.persistSeen).toBe(false);
            segment = ["tune-in"];
            hiddenSinceSeen = false;
            continue;
          }
          if ((e.type === "dismiss" || e.type === "escape") && before.step) {
            expect(state).toEqual({ seen: true });
            expect(r.persistSeen).toBe(true);
          } else if (e.type === "request-submitted" && before.step === "request") {
            expect(state).toEqual({ seen: true });
            expect(r.persistSeen).toBe(true);
          } else if (before.step && MATCH[before.step] === e.type) {
            expect(state.step).toBe(ORDER[ORDER.indexOf(before.step) + 1]);
          } else {
            expect(state).toEqual(before);
            expect(r.persistSeen).toBe(false);
          }
          if (state.seen && !state.step) hiddenSinceSeen = true;
          if (hiddenSinceSeen) expect(state.step).toBeUndefined();
          if (state.step && state.step !== segment[segment.length - 1]) segment.push(state.step);
          expect(ORDER.slice(0, segment.length)).toEqual(segment);
        }
      }),
      { numRuns: NUM_RUNS * 3 },
    );
  });
});
