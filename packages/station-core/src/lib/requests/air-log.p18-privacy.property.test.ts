import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { airLogView } from "./air-log";
import { emptyState } from "./store";
import { arbAssignmentFor, arbRecord, arbTime } from "./testing/arbitraries";
import { playlist } from "./testing/fixtures";

const FIELDS = ["requestId", "airedMs", "blockId", "personaId", "readText", "readDurationMs", "trackFile", "assignedMs"].sort();

/** How often `needle` occurs in `haystack`. */
const occurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe("Air_Log view", () => {
  // Feature: listener-requests, Property 18: Air_Log response privacy
  it("Property 18: the response holds only Air_Assignment fields and the server time, never keys, tokens or rejected records", () => {
    fc.assert(
      fc.property(
        fc.array(arbRecord, { maxLength: 8 }),
        fc.array(fc.stringMatching(/^tok-[a-z0-9]{12}$/), { maxLength: 3 }),
        arbTime,
        (records, tokens, t) => {
          const uniq = [...new Map(records.map((r) => [r.requestId, r])).values()];
          // Assignments only for records that were not rejected, with extra fields smuggled in.
          const assignments = uniq
            .filter((r) => !r.rejectReason)
            .map((r) => ({
              ...fc.sample(arbAssignmentFor(fc.constant(r.requestId), fc.constant(t - 600_000)), { numRuns: 1, seed: r.submittedMs })[0]!,
              listenerKey: r.listenerKey,
              networkKey: r.networkKey,
              listenerToken: tokens[0] ?? "tok-none",
            }));
          const state = { ...emptyState(), records: Object.fromEntries(uniq.map((r) => [r.requestId, r])), airLog: { assignments } };
          const view = airLogView(state, t, playlist);
          ok(JSON.stringify(Object.keys(view).sort()) === JSON.stringify(["assignments", "utcMs"]), "extra top-level keys");
          ok(view.utcMs === t, "utcMs is not the server time");
          for (const a of view.assignments) ok(JSON.stringify(Object.keys(a).sort()) === JSON.stringify(FIELDS), () => `keys ${Object.keys(a)}`);
          const body = JSON.stringify(view);
          // fast-check feeds the same names ("caller", "constructor", ...) to request ids and to free text, so a
          // rejected record's id or a key can equal a field the test itself put into an aired assignment. Such a
          // value may appear only as often as those Air_Assignment fields hold it; any further copy is a leak.
          const legit = JSON.stringify({
            utcMs: t,
            assignments: assignments.map((a) => Object.fromEntries(FIELDS.map((f) => [f, a[f as keyof typeof a]]))),
          });
          const leaked = (value: string) => occurrences(body, `"${value}"`) > occurrences(legit, `"${value}"`);
          for (const r of uniq) {
            ok(!leaked(r.listenerKey) && !leaked(r.networkKey), () => `key of ${r.requestId} leaked`);
            if (r.rejectReason) {
              ok(view.assignments.every((a) => a.requestId !== r.requestId), () => `rejected ${r.requestId} leaked`);
              ok(!leaked(r.requestId), () => `rejected ${r.requestId} leaked`);
            }
          }
          for (const tok of tokens) ok(!body.includes(tok), "token leaked");
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
