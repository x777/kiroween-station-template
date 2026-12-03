// station-template tasks 9.10 and 9.12 (Req 2.1, 9.1, 9.3, 9.4, 9.6): the radio's components show the station's own
// words from its config: identity.name and tagline on the cabinet, skin.copy.labels on the dial and the slip,
// skin.copy.notices in the notices, skin.copy.guide in the guide, and one class per skin.effects flag on the cabinet.
// The lamp keeps its text label. Rendered to static markup in Node, so no browser is needed.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dialSpecOf } from "../../lib/radio/dial";
import { HAUNTED_CODES } from "../../lib/radio/notices";
import { lampOf } from "../../lib/radio/radio-state";
import { LEGACY_DIAL, LEGACY_STATION_CONFIG } from "../../test/legacy-station";
import { GhostGuide } from "./GhostGuide";
import { HauntedNotice } from "./HauntedNotice";
import { OnAirLamp } from "./OnAirLamp";
import { RadioCabinet } from "./RadioCabinet";
import { RequestSlip } from "./RequestSlip";
import { TuningDial } from "./TuningDial";

const am = dialSpecOf({ band: "AM", min: 550, max: 1500, step: 10, page: 100, station: 1110, lockOnHalfWidth: 20 });
const notices = Object.fromEntries(HAUNTED_CODES.map((code) => [code, { opening: `Opening of ${code}.`, plain: `Plain words for ${code}.` }]));
const guide = {
  name: "Percy",
  steps: [
    { id: "tune-in", text: "Press Tune in and I will show you to a seat." },
    { id: "dial", text: "Turn the dial or use the arrow keys." },
    { id: "request", text: "Write a letter to the station below." },
  ],
};
const noop = () => {};
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

describe("the cabinet", () => {
  it("shows identity.name and tagline, the block's show label and one class per effect that is on", () => {
    // RadioCabinet has no hooks, so calling it gives the element tree to render, with its children in place.
    const out = html(
      RadioCabinet({
        theme: "walnut",
        name: "Test Station",
        tagline: "Hymns for the evening",
        effects: { tubeGlow: true, grain: false, crackle: true, cursorBlink: true },
        showLabel: "The Vigil, kept by Amos Whitlock",
        lamp: createElement(OnAirLamp, { lamp: lampOf("on-air"), attr: "on" }),
        children: "body",
      }),
    );
    expect(out).toContain('<div class="cabinet cabinet--tube-glow cabinet--cursor-blink" data-theme="walnut">');
    expect(out).toContain('<h1 class="cabinet__name">Test Station</h1>');
    expect(out).toContain('<p class="cabinet__tagline">Hymns for the evening</p>');
    expect(out).toContain('<p class="cabinet__show">The Vigil, kept by Amos Whitlock</p>');
    expect(out).toContain('<span class="lamp__label" role="status">ON AIR</span>');
    expect(out).not.toMatch(/Godwoken|talks back/);
  });

  it("shows the legacy station's name, tagline and effects from the fixture config", () => {
    const { identity, skin } = LEGACY_STATION_CONFIG;
    const out = html(RadioCabinet({ theme: "evening", name: identity.name, tagline: identity.tagline, effects: skin.effects, lamp: null, children: null }));
    expect(out).toContain('<div class="cabinet cabinet--tube-glow cabinet--grain" data-theme="evening">');
    expect(out).toContain('<h1 class="cabinet__name">Godwoken Air</h1><p class="cabinet__tagline">The station that talks back</p>');
    expect(out).not.toContain("cabinet__show");
  });
});

describe("the tuning dial", () => {
  it("prints the station's unit and labels, with plain defaults built from the name and the dial", () => {
    const on = html(createElement(TuningDial, { value: 1110, onChange: noop, spec: am, unit: "kc", stationName: "Test Station", labels: { backHome: "Back to the set", dialStatic: "hiss" } }));
    expect(on).toContain('aria-valuetext="1110 kc, Test Station"');
    expect(on).toContain("Arrow keys tune by 10 kc. Page Up and Page Down by 100 kc. Home and End jump to the ends.");
    expect(on).toContain(">Back to the set</button>");
    const off = html(createElement(TuningDial, { value: 600, onChange: noop, spec: am, unit: "kc", stationName: "Test Station", labels: { dialStatic: "hiss", dialHelp: "Turn the knob." } }));
    expect(off).toContain('aria-valuetext="600 kc, hiss"');
    expect(off).toContain('<span class="dial__station">hiss</span>');
    expect(off).toContain('<p id="dial-help" class="dial__help">Turn the knob.</p>');
    expect(off).toContain(">Back to Test Station</button>");
    const plain = html(createElement(TuningDial, { value: 600, onChange: noop, spec: am, unit: "kc", stationName: "Test Station", labels: {} }));
    expect(plain).toContain('<span class="dial__station">static</span>');
  });

  it("reads the legacy labels to the same words the dial printed before", () => {
    const { labels } = LEGACY_STATION_CONFIG.skin.copy;
    const out = html(createElement(TuningDial, { value: 1000, onChange: noop, spec: LEGACY_DIAL, unit: "MHz", stationName: "Godwoken Air", labels }));
    expect(out).toContain('aria-valuetext="100.0 MHz, static"');
    expect(out).toContain('<p id="dial-help" class="dial__help">Arrow keys tune by 0.1 MHz. Page Up and Page Down by 1 MHz. Home and End jump to the ends.</p>');
    expect(out).toContain(">Back to Godwoken Air</button>");
  });
});

describe("the notices, the guide and the request slip", () => {
  it("show skin.copy.notices", () => {
    const out = html(createElement(HauntedNotice, { code: "request-not-found", notices }));
    expect(out).toContain("<strong>Opening of request-not-found.</strong> Plain words for request-not-found.");
    expect(html(createElement(HauntedNotice, { code: "unknown", notices, onRetune: noop }))).toContain('role="alert"');
  });

  it("show skin.copy.guide under the guide's own name", () => {
    const out = html(createElement(GhostGuide, { guide: { step: "dial", seen: false }, copy: guide, notices, condition: "dead-air", onDismiss: noop, onEscape: noop, onAskWisp: noop }));
    expect(out).toContain('aria-label="Percy, the station guide"');
    expect(out).toContain("<p>Turn the dial or use the arrow keys.</p>");
    expect(out).toContain("Got it, Percy");
    expect(out).toContain("Ask Percy");
    expect(out).toContain("<strong>Opening of dead-air.</strong> Plain words for dead-air.");
    expect(out).not.toContain("Wisp");
  });

  it("label the slip's send button from skin.copy.labels.send and word its network notice from the station", () => {
    const view = { catalog: [], catalogState: "error" as const, submitting: false, acceptedCount: 0 };
    const out = html(createElement(RequestSlip, { view, notices, sendLabel: "Post the letter", onSubmit: async () => false, onRetryCatalog: noop }));
    expect(out).toContain("Post the letter</button>");
    expect(out).toContain("<p>Opening of request-network. The record list did not arrive.</p>");
    expect(html(createElement(RequestSlip, { view, notices, onSubmit: async () => false, onRetryCatalog: noop }))).toContain("Send the slip</button>");
  });
});
