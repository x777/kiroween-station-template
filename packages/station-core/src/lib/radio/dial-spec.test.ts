// station-template task 9.7 (Req 3.2, 9.3): the dial functions take the station's DialSpec, in integer band units.
// The legacy FM dial keeps today's text, scale and steps; an AM dial prints kHz (or the station's own unit, such as
// "kc") and pages by its own step.
import { describe, expect, it } from "vitest";
import { createStation } from "../config/create-station";
import { LEGACY_DIAL } from "../../test/legacy-station";
import { rootStationConfig, rootStationContent } from "../../test/station-config";
import * as radioConstants from "./constants";
import {
  clampTenths,
  defaultDialUnit,
  dialScale,
  dialSpecOf,
  dialValueText,
  formatFrequency,
  frequencyValue,
  isLockedOn,
  parseFrequency,
  quantizeMhz,
  stepDial,
  stepText,
  tenthsToMhz,
  type DialSpec,
} from "./dial";

/** An AM dial like the one station-template task 11 gives Godwoken Air: 550 to 1500 kc, the station at 1110. */
const AM: DialSpec = { band: "AM", min: 550, max: 1500, step: 10, page: 100, station: 1110, lockOnHalfWidth: 20 };

describe("the core holds no dial of a station", () => {
  it("keeps only the page step default among the dial constants", () => {
    const names = Object.keys(radioConstants);
    for (const gone of ["DIAL_MIN_TENTHS", "DIAL_MAX_TENTHS", "DIAL_STEP_TENTHS", "STATION_FREQUENCY_TENTHS", "LOCK_ON_HALF_WIDTH_TENTHS", "DIAL_MIN_MHZ", "STATION_FREQUENCY_MHZ"]) {
      expect(names).not.toContain(gone);
    }
    expect(radioConstants.DIAL_PAGE_TENTHS).toBe(10);
  });

  it("dialSpecOf pages by ten fine steps when the config names no page step", () => {
    expect(dialSpecOf({ band: "FM", min: 875, max: 1080, step: 1, station: 966, lockOnHalfWidth: 2 }).page).toBe(10);
    expect(dialSpecOf({ ...AM, page: undefined }).page).toBe(100);
    expect(dialSpecOf(AM)).toEqual(AM);
  });
});

describe("formatting switches on the band", () => {
  it("FM reads tenths of a MHz, AM reads kHz or the station's unit", () => {
    expect(formatFrequency(966, LEGACY_DIAL)).toBe("96.6 MHz");
    expect(formatFrequency(1110, AM)).toBe("1110 kHz");
    expect(formatFrequency(1110, AM, "kc")).toBe("1110 kc");
    expect([defaultDialUnit("FM"), defaultDialUnit("AM")]).toEqual(["MHz", "kHz"]);
    expect([frequencyValue(966, LEGACY_DIAL), frequencyValue(1110, AM)]).toEqual(["96.6", "1110"]);
    expect([tenthsToMhz(966, LEGACY_DIAL), tenthsToMhz(1110, AM)]).toEqual([96.6, 1110]);
  });

  it("the value text names the station only when the dial is locked on", () => {
    expect(dialValueText(966, LEGACY_DIAL, "Godwoken Air")).toBe("96.6 MHz, Godwoken Air");
    expect(dialValueText(1090, AM, "Godwoken Air", "kc")).toBe("1090 kc, Godwoken Air");
    expect(dialValueText(1080, AM, "Godwoken Air", "kc")).toBe("1080 kc, static");
  });

  it("parseFrequency reads a formatted frequency back, and nothing else", () => {
    expect(parseFrequency("96.6 MHz", LEGACY_DIAL)).toBe(966);
    expect(parseFrequency("1110 kc", AM)).toBe(1110);
    expect(parseFrequency("1110", AM)).toBe(1110);
    for (const bad of ["", "96", "96.66 MHz", "abc", "40.0 MHz"]) expect(parseFrequency(bad, LEGACY_DIAL), bad).toBeUndefined();
    expect(parseFrequency("1600 kHz", AM)).toBeUndefined();
  });
});

describe("an AM dial steps by its own grid", () => {
  it("arrow and page keys move by 10 and 100 kHz and stop at the ends", () => {
    expect(stepDial(1110, "ArrowUp", AM)).toBe(1120);
    expect(stepDial(1110, "PageDown", AM)).toBe(1010);
    expect(stepDial(1490, "PageUp", AM)).toBe(1500);
    expect([stepDial(900, "Home", AM), stepDial(900, "End", AM)]).toEqual([550, 1500]);
  });

  it("any position rounds onto the 10 kHz grid, and lock-on spans the station's range", () => {
    expect([clampTenths(1113, AM), clampTenths(1115, AM), clampTenths(20, AM), clampTenths(Number.NaN, AM)]).toEqual([1110, 1120, 550, 1110]);
    expect(quantizeMhz(1093.2, AM)).toBe(1090);
    expect([1080, 1090, 1110, 1130, 1140].map((t) => isLockedOn(t, AM))).toEqual([false, true, true, true, false]);
  });

  it("the help text says each step in the band's unit, as today on FM", () => {
    expect([stepText(LEGACY_DIAL.step, LEGACY_DIAL), stepText(LEGACY_DIAL.page, LEGACY_DIAL)]).toEqual(["0.1 MHz", "1 MHz"]);
    expect([stepText(AM.step, AM, "kc"), stepText(AM.page, AM, "kc")]).toEqual(["10 kc", "100 kc"]);
  });
});

describe("dialScale", () => {
  it("prints today's FM scale: a tick every 1 MHz from 88 and a number every 4 MHz", () => {
    const scale = dialScale(LEGACY_DIAL);
    expect(scale.map((t) => t.at)).toEqual(Array.from({ length: 21 }, (_, i) => 880 + i * 10));
    expect(scale.filter((t) => t.label !== undefined).map((t) => [t.at, t.label])).toEqual([
      [880, "88"],
      [920, "92"],
      [960, "96"],
      [1000, "100"],
      [1040, "104"],
      [1080, "108"],
    ]);
  });

  it("gives an AM dial at most 25 round ticks with kHz numbers", () => {
    const scale = dialScale(AM);
    expect(scale.length).toBeLessThanOrEqual(25);
    expect(scale.every((t) => t.at % 50 === 0 && t.at >= AM.min && t.at <= AM.max)).toBe(true);
    expect(scale.filter((t) => t.label !== undefined).map((t) => t.label)).toEqual(["600", "800", "1000", "1200", "1400"]);
  });
});

describe("createStation hands the radio its dial", () => {
  it("as a DialSpec, with the unit from skin.copy.labels and the station's name", () => {
    const station = createStation({ config: rootStationConfig(), content: rootStationContent() });
    expect(station.dial).toEqual(LEGACY_DIAL);
    expect([station.dialUnit, station.stationName]).toEqual(["MHz", "Godwoken Air"]);
    const config = rootStationConfig();
    config.dial = { band: "AM", min: 550, max: 1500, step: 10, station: 1110, lockOnHalfWidth: 20 };
    config.skin.copy.labels = { backHome: "Back to Godwoken Air" };
    const am = createStation({ config, content: rootStationContent() });
    expect(am.dial).toEqual(AM);
    expect(am.dialUnit).toBe("kHz");
  });
});
