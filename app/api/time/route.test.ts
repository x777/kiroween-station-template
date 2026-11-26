import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/time", () => {
  it("returns exactly { utcMs } with no-store caching", async () => {
    const before = Date.now();
    const res = GET();
    const body = await res.json();
    expect(Object.keys(body)).toEqual(["utcMs"]);
    expect(typeof body.utcMs).toBe("number");
    expect(body.utcMs).toBeGreaterThanOrEqual(before);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
