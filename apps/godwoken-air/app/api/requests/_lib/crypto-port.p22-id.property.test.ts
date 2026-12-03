import fc from "fast-check";
import { describe, it } from "vitest";
import { REQUEST_ID_BITS } from "@station/core/lib/requests/constants";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { createCryptoPort } from "./crypto-port";

describe("CryptoPort", () => {
  // Feature: listener-requests, Property 22: Request_Id uniqueness and shape
  it("Property 22: generated Request_Ids are distinct, URL-safe and carry at least 96 bits", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), fc.integer({ min: 1, max: 200 }), (salt, n) => {
        const port = createCryptoPort(salt);
        const ids = Array.from({ length: n }, () => port.randomId(REQUEST_ID_BITS));
        ok(new Set(ids).size === ids.length, "duplicate id");
        for (const id of ids) {
          ok(/^[A-Za-z0-9_-]+$/.test(id), () => `not URL-safe: ${id}`);
          ok(Buffer.from(id, "base64url").length * 8 >= 96, () => `too short: ${id}`);
        }
        // The keyed hash is stable for a salt and differs between salts.
        ok(port.keyedHash("x") === createCryptoPort(salt).keyedHash("x"), "hash not stable");
        ok(port.keyedHash("x") !== createCryptoPort(`${salt}!`).keyedHash("x"), "hash ignores the salt");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
