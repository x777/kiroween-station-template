// Feature: ai-dj-tts, Property 25: Request reads are faithful, bounded and deterministic
import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { NUM_RUNS, insideLate, ok } from "../scheduler/testing/helpers";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, MAX_WORDS_FOR_SEGMENT } from "./constants";
import { validateScript } from "./copy-validator";
import { composeRequestRead, dedicationForRead, fillTemplate, sanitizeListenerText } from "./request-read";
import { testRules } from "./testing/arbitraries";
import { arbRequestCase, withRequest } from "./testing/request-cases";
import { estimateDurationMs } from "./words";

const rules = testRules();
const arbCase = arbRequestCase.chain((c) => {
  const onAir = insideLate(c.slotStartMs, c.blockConfig) ? "late-night" : "evening";
  return fc.record({ c: fc.constant(c), request: withRequest(c, onAir), onAir: fc.constant(onAir) });
});

describe("composeRequestRead", () => {
  it("Property 25: reads contain the name and quoted title, stay in bounds, validate and repeat exactly", () => {
    fc.assert(
      fc.property(arbCase, ({ c, request, onAir }) => {
        const inputFor = (x: typeof c, req: typeof request) => ({ request: req, slotStartMs: x.slotStartMs, personas: x.personas, blockConfig: x.blockConfig, playlist: x.playlist, licenses: indexManifest({ version: 1, assets: x.assets }), rules });
        const r = composeRequestRead(inputFor(c, request));
        ok(JSON.stringify(composeRequestRead(inputFor(structuredClone(c), structuredClone(request)))) === JSON.stringify(r), "not deterministic");
        // Names <= 32, dedications <= 200, title and artist <= 80 characters: never too long.
        ok(r.ok, () => `rejected with ${!r.ok && r.error}: ${JSON.stringify(request)}`);
        const { title, artist } = c.titles[onAir];
        const read = r.read;
        const persona = c.personas.find((p) => p.personaId === c.blockConfig.blocks.find((b) => b.blockId === onAir)!.personaId)!;
        ok(read.text.includes(sanitizeListenerText(request.displayName)), "name missing");
        ok(read.text.includes(`"${title}"`), "quoted title missing");
        ok(read.requestId === request.requestId && read.segmentId === `request-${request.requestId}`, "request id not carried");
        ok(read.personaId === persona.personaId && read.blockId === onAir, "wrong persona");
        const ms = estimateDurationMs(read.text);
        ok(ms >= DJ_SEGMENT_MIN_MS && ms <= DJ_SEGMENT_MAX_MS && read.durationMs === ms, () => `duration ${ms}`);
        const v = validateScript(read.text, read.mentions, { allowedMentions: [title, artist], maxWords: MAX_WORDS_FOR_SEGMENT }, rules);
        ok(v.ok, () => `read rejected: ${JSON.stringify(!v.ok && v.violations)}`);
        // The text is a persona template with only placeholders filled, plus optionally the closing line.
        const values = { name: sanitizeListenerText(request.displayName), dedication: dedicationForRead(request.dedication), title: `"${title}"`, artist };
        const candidates = [
          ...persona.requestRead.withDedication.map((t) => fillTemplate(t, values)),
          ...persona.requestRead.withoutDedication.map((t) => fillTemplate(t, { ...values, dedication: "" })),
        ];
        ok(
          candidates.some((t) => read.text === t || read.text === `${t} ${persona.requestRead.closingLine}`),
          () => `text is not a filled template: ${read.text}`,
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
