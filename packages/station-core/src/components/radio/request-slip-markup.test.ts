// The slip's record list: records of the block on air can be picked, every other one is a disabled option whose visible
// text names the show it airs in. Rendered to static markup in Node, so no browser is needed.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RequestSlip } from "./RequestSlip";
import type { SlipView } from "./request-slip-controller";

const view: SlipView = {
  catalog: [
    { file: "a.mp3", title: "Noon Song", artist: "Band", airsIn: [{ blockId: "noon", showLabel: "Noon with Ada" }] },
    { file: "b.mp3", title: "Dusk Song", artist: "Band", airsIn: [{ blockId: "dusk", showLabel: "Dusk with Moth" }] },
  ],
  catalogState: "ready",
  submitting: false,
  acceptedCount: 0,
};
const slip = (currentBlockId?: string) =>
  renderToStaticMarkup(createElement(RequestSlip, { view, notices: {}, onSubmit: async () => true, onRetryCatalog: () => {}, ...(currentBlockId ? { currentBlockId } : {}) }));

describe("the request slip's record list", () => {
  it("disables the records of other blocks, with the show they air in as text", () => {
    const out = slip("dusk");
    expect(out).toContain('<option value="b.mp3">Dusk Song — Band</option>');
    expect(out).toContain('<option value="a.mp3" disabled="">Noon Song — Band (airs in Noon with Ada)</option>');
  });

  it("follows the block on air", () => {
    expect(slip("noon")).toContain('<option value="b.mp3" disabled="">Dusk Song — Band (airs in Dusk with Moth)</option>');
    expect(slip()).not.toContain("airs in");
    expect(slip("dawn")).toContain("No records to pick");
  });
});
