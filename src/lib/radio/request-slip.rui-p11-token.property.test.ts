// Feature: retro-radio-ui, Property 11: Listener token shape
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LISTENER_TOKEN_MAX, LISTENER_TOKEN_MIN } from "@station/core/lib/requests/constants";
import { encodeListenerToken, isStoredTokenValid } from "./request-slip";
import { NUM_RUNS } from "./testing/arbitraries";

const arbBytes = fc.uint8Array({ minLength: 16, maxLength: 16 });
const ref = (b: Uint8Array) => Buffer.from(b).toString("base64url");

describe("listener token", () => {
  it("Property 11: 16 bytes encode to a valid 22-character base64url token, injectively", () => {
    fc.assert(
      fc.property(arbBytes, arbBytes, (a, b) => {
        const ta = encodeListenerToken(a);
        expect(ta).toMatch(/^[A-Za-z0-9_-]{22}$/);
        expect(ta).toBe(ref(a));
        expect(isStoredTokenValid(ta)).toBe(true);
        expect(ta.length).toBeGreaterThanOrEqual(LISTENER_TOKEN_MIN);
        expect(ta.length).toBeLessThanOrEqual(LISTENER_TOKEN_MAX);
        const same = a.every((x, i) => x === b[i]);
        expect(encodeListenerToken(b) === ta).toBe(same);
      }),
      { numRuns: NUM_RUNS * 3 },
    );
    expect(isStoredTokenValid("short")).toBe(false);
    expect(isStoredTokenValid("has whitespace in the token")).toBe(false);
    expect(isStoredTokenValid(42)).toBe(false);
  });
});
