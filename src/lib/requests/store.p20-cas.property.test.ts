import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { MemoryStore, emptyState } from "./store";

describe("Memory_Store", () => {
  // Feature: listener-requests, Property 20: Store compare-and-set
  it("Property 20: save succeeds iff expectedVersion equals the stored version, and each accepted write raises the version", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ writer: fc.integer({ min: 0, max: 2 }), reload: fc.boolean(), versionSkew: fc.integer({ min: -2, max: 2 }) }), { maxLength: 30 }),
        async (ops) => {
          const store = new MemoryStore();
          const seen = [0, 0, 0];
          let truth = 0;
          for (const op of ops) {
            if (op.reload) seen[op.writer] = (await store.load()).version;
            const expected = seen[op.writer]! + (op.reload ? op.versionSkew : 0);
            const next = { ...emptyState(), version: 999, records: {} };
            const res = await store.save(next, expected);
            ok(res.ok === (expected === truth), () => `save(${expected}) with stored ${truth} gave ${res.ok}`);
            const after = (await store.load()).version;
            if (res.ok) {
              ok(after > truth, () => `version did not increase: ${truth} -> ${after}`);
              truth = after;
              seen[op.writer] = after;
            } else ok(after === truth, "refused write changed the version");
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
