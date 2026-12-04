// Regression for the Property 4 counterexample: a queued body with an invented reason.
import { describe, expect, it } from "vitest";
import { parseCatalogResponse, parseSubmitResponse, slipDisplay, slipOptions, type CatalogTrack } from "./request-slip";

describe("parseSubmitResponse regression", () => {
  it("a queued body that carries a reason is not the documented shape and parses to network", () => {
    expect(parseSubmitResponse(200, { status: "queued", reason: "nope", requestId: "ok_id_123" })).toEqual({ kind: "network" });
    expect(parseSubmitResponse(201, { status: "queued", requestId: "ok_id_123" })).toEqual({ kind: "submitted", status: "queued", requestId: "ok_id_123" });
  });
});

describe("an off_block rejection", () => {
  const rejected = (over: Record<string, unknown>) => parseSubmitResponse(422, { status: "rejected", reason: "off_block", requestId: "ok_id_123", ...over });

  it("shows the show the record airs in, and keeps it through a later network failure", () => {
    const r = rejected({ airsIn: "Afternoons with Ada" });
    expect(r).toEqual({ kind: "submitted", status: "rejected", reason: "off_block", requestId: "ok_id_123", airsIn: "Afternoons with Ada" });
    const d = slipDisplay(undefined, r, 0);
    expect(d.reasonText).toBe("That record belongs to another programme. It airs in Afternoons with Ada. Pick one from the current show.");
    expect(slipDisplay(d, { kind: "network" }, 0).reasonText).toBe(d.reasonText);
    expect(slipDisplay(undefined, rejected({}), 0).reasonText).toBe("That record belongs to another programme. Pick one from the current show.");
  });

  it("parses an airsIn of another shape, or on another reason, to network", () => {
    for (const airsIn of ["", "  ", 7, null, {}, ["x"], "x".repeat(201)]) expect(rejected({ airsIn })).toEqual({ kind: "network" });
    expect(rejected({ reason: "queue_full", airsIn: "Afternoons with Ada" })).toEqual({ kind: "network" });
  });
});

describe("the record list", () => {
  const track = (file: string, airsIn?: CatalogTrack["airsIn"]): CatalogTrack => ({ file, title: `Song ${file}`, artist: "Band", ...(airsIn ? { airsIn } : {}) });
  const catalog = [
    track("a", [{ blockId: "noon", showLabel: "Noon with Ada" }]),
    track("b", [{ blockId: "dusk", showLabel: "Dusk with Moth" }]),
    track("c", [{ blockId: "noon", showLabel: "Noon with Ada" }, { blockId: "dusk", showLabel: "Dusk with Moth" }]),
    track("d", [{ blockId: "noon" }]),
    track("e"),
  ];

  it("offers the current block's records first and disables the others with the show they air in", () => {
    expect(slipOptions(catalog, "dusk")).toEqual([
      { file: "b", text: "Song b — Band", disabled: false },
      { file: "c", text: "Song c — Band", disabled: false },
      { file: "e", text: "Song e — Band", disabled: false },
      { file: "a", text: "Song a — Band (airs in Noon with Ada)", disabled: true, airsIn: "Noon with Ada" },
      { file: "d", text: "Song d — Band (not in the current show)", disabled: true },
    ]);
  });

  it("changes with the block on air, and names every show of a record that has several", () => {
    const off = (block?: string) => slipOptions(catalog, block).filter((o) => o.disabled).map((o) => o.file);
    expect([off("noon"), off("dusk"), off("dawn"), off()]).toEqual([["b"], ["a", "d"], ["a", "b", "c", "d"], []]);
    expect(slipOptions(catalog, "dawn").find((o) => o.file === "c")?.airsIn).toBe("Noon with Ada or Dusk with Moth");
  });

  it("parses the catalog response defensively", () => {
    const row = { file: "a", title: "A", artist: "B" };
    const parse = (airsIn: unknown) => parseCatalogResponse(200, { tracks: [{ ...row, airsIn }] });
    expect(parse([{ blockId: "noon", showLabel: "Noon", extra: 1 }])).toEqual([{ ...row, airsIn: [{ blockId: "noon", showLabel: "Noon" }] }]);
    expect(parse([])).toEqual([{ ...row, airsIn: [] }]);
    for (const bad of [undefined, null, "noon", {}, [null], ["noon"], [{ blockId: "" }], [{ blockId: 3 }], [{ blockId: "noon", showLabel: 3 }]]) expect(parse(bad)).toEqual([row]);
    expect(parseCatalogResponse(200, { tracks: [null, 3, { file: "a" }, row] })).toEqual([row]);
    for (const body of [undefined, null, [], {}, { tracks: {} }]) expect(parseCatalogResponse(200, body)).toBeUndefined();
    expect(parseCatalogResponse(500, { tracks: [row] })).toBeUndefined();
  });
});
