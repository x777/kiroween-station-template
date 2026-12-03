// station-template task 9.12 (Req 2.1, 9.1): the radio's storage keys carry a slug of the station's identity.name, so
// the legacy station keeps today's keys (and the listeners' stored tokens and requests keep working) and two stations
// on one origin keep apart.
import { describe, expect, it } from "vitest";
import { STATION_NAME } from "../../test/legacy-station";
import { createRequestSlipController, stationSlug, storageKeysFor, type FetchJson, type StoragePort } from "./request-slip-controller";

describe("storageKeysFor", () => {
  it("keeps the legacy station's keys", () => {
    expect(storageKeysFor(STATION_NAME)).toEqual({
      listenerToken: "godwoken-air:listener-token",
      trackedRequest: "godwoken-air:tracked-request",
      guideSeen: "godwoken-air:guide-seen",
    });
  });

  it("slugs any station name", () => {
    expect(stationSlug("Kiro Community Radio")).toBe("kiro-community-radio");
    expect(stationSlug("  Crème Brûlée FM!! ")).toBe("creme-brulee-fm");
    expect(stationSlug("~/kcr")).toBe("kcr");
    expect(storageKeysFor("Kiro Community Radio").guideSeen).toBe("kiro-community-radio:guide-seen");
    expect(storageKeysFor("!!!").listenerToken).toBe("station:listener-token");
  });

  it("stores the tracked request under the station's own key", async () => {
    const data: Record<string, string> = {};
    const storage: StoragePort = { get: (k) => data[k], set: (k, v) => void (data[k] = v), remove: (k) => void delete data[k] };
    const fetchJson: FetchJson = async (url, init) => (url === "/api/requests" && init?.method === "POST" ? { status: 201, body: { requestId: "req_1", status: "queued" } } : { status: 200, body: { tracks: [] } });
    const keys = storageKeysFor("Kiro Community Radio");
    const c = createRequestSlipController({ fetchJson, storage, storageKeys: keys, getListenerToken: () => "AAAAAAAAAAAAAAAAAAAAAA", setTimer: () => () => {}, stationNow: () => 0 });
    expect(await c.submit({ trackFile: "x", displayName: "Ada", dedication: "" })).toBe(true);
    expect(Object.keys(data)).toEqual(["kiro-community-radio:tracked-request"]);
    c.dispose();
  });
});
