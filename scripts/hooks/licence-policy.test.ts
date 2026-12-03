// station-template task 14.2 (Req 12.1): the License_Guard holds its own copy of the licence policy, because hooks run it
// with plain Node. The copy equals the core's, and both judge a row the same way (Property 12 covers the rules).
import { describe, expect, it } from "vitest";
import * as core from "../../packages/station-core/src/lib/licenses/policy";
import * as guard from "./guards.mjs";

describe("the guard's licence policy", () => {
  it("equals the core's", () => {
    expect(guard.LICENCE_POLICY).toEqual(core.LICENCE_POLICY);
    expect(guard.LEGACY_LICENCE_POLICY).toEqual(core.LEGACY_LICENCE_POLICY);
  });
});
