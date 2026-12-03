import { describe, expect, it } from "vitest";
import { createFetchServerTime, type FetchLikeResponse } from "./fetch-server-time";

function response(body: unknown, date: string | null, ok = true): FetchLikeResponse {
  return {
    ok,
    headers: { get: (name) => (name.toLowerCase() === "date" ? date : null) },
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
  };
}

describe("createFetchServerTime", () => {
  it("reads utcMs from the JSON body without caching", async () => {
    let seen: { url: string; cache?: string } | undefined;
    const fetchTime = createFetchServerTime(async (url, init) => {
      seen = { url, cache: init?.cache };
      return response({ utcMs: 1_800_000_000_123 }, null);
    });
    await expect(fetchTime()).resolves.toBe(1_800_000_000_123);
    expect(seen).toEqual({ url: "/api/time", cache: "no-store" });
  });

  it("falls back to the Date header", async () => {
    const fetchTime = createFetchServerTime(async () => response(new Error("not json"), "Thu, 26 Nov 2026 20:00:00 GMT"));
    await expect(fetchTime()).resolves.toBe(Date.UTC(2026, 10, 26, 20, 0, 0));
  });

  it("uses the Date header when the route is missing", async () => {
    const fetchTime = createFetchServerTime(async () => response(null, "Thu, 26 Nov 2026 20:00:01 GMT", false));
    await expect(fetchTime()).resolves.toBe(Date.UTC(2026, 10, 26, 20, 0, 1));
  });

  it("rejects when neither utcMs nor Date is usable", async () => {
    const fetchTime = createFetchServerTime(async () => response({ utcMs: "soon" }, null));
    await expect(fetchTime()).rejects.toThrow();
  });
});
