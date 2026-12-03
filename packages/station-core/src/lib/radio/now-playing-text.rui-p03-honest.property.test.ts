// Feature: retro-radio-ui, Property 3: Honest now-playing
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyAirLog } from "../requests/overlay";
import { resolvePlayback } from "../scheduler/resolve-playback";
import { scheduleForStationTime } from "../scheduler/schedule-for-time";
import { nowPlayingText } from "./now-playing-text";
import { programAt } from "./program";
import type { RadioState } from "./radio-state";
import { NUM_RUNS, arbProgramCase } from "./testing/arbitraries";
import { refPrevious, refText } from "./testing/oracles";
import { LEGACY_TEXT_CONTEXT } from "../../test/legacy-station";

const STATES: RadioState[] = ["off", "static", "joining", "on-air", "dead-air"];

describe("now-playing text", () => {
  it("Property 3: programAt matches the resolver oracle and the text matches the reference table with no ids, paths or codes", () => {
    let requestReads = 0;
    fc.assert(
      fc.property(arbProgramCase, fc.constantFrom(...STATES), (c, state) => {
        const onAir = applyAirLog(scheduleForStationTime(c.t, c.ctx.base).schedule, c.airLog, c.ctx.overlay);
        const expected = resolvePlayback(onAir, c.t, c.unavailable, c.ctx.resolve);
        const got = programAt(c.t, c.airLog, c.unavailable, c.ctx);
        expect(got.nowPlaying).toEqual(expected);
        const prev = refPrevious(onAir.items, expected.item.startMs);
        expect(got.previous).toEqual(prev);

        const text = nowPlayingText(state, got.nowPlaying, got.previous, { ...LEGACY_TEXT_CONTEXT, personaNames: c.personaNames });
        expect(text).toEqual(refText(state, expected, prev, c.personaNames));
        if (expected.item.segmentId?.startsWith("request-")) requestReads++;

        const item = expected.item;
        const allowedDigits = [item.title ?? "", item.artist ?? "", prev?.title ?? "", prev?.artist ?? ""].join(" ");
        for (const s of [text.primary, text.secondary ?? ""]) {
          expect(s.includes(item.id)).toBe(false);
          if (item.assetFile) expect(s.includes(item.assetFile)).toBe(false);
          expect(s).not.toMatch(/public\/|\.wav|\.mp3/i);
          if (expected.errorCode) expect(s.includes(expected.errorCode)).toBe(false);
          for (const run of s.match(/\d{4,}/g) ?? []) expect(allowedDigits.includes(run)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
    expect(requestReads).toBeGreaterThan(0);
  }, 120_000);
});
