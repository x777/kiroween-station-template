// Feature: station-template, Property 6: Persona and theme follow the block
// For all valid configs and instants, the personaId of the DJ item at that instant and the active themeName both come
// from the block that contains the instant (the block blockAt resolves for the start of the item on air).
// Validates: Requirements 7.5, 9.1.
import fc from "fast-check";
import { describe, it } from "vitest";
import { blockThemesOf } from "../config/block-grid";
import { activeTheme } from "../radio/theme";
import { blockAt, resolveBlockIntervals } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { resolvePlayback } from "./resolve-playback";
import { arbStationTime } from "./testing/arbitraries";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

const arbCase = arbGridCase.chain((c) => {
  const { schedule } = buildSchedule(c.inputs);
  return fc.record({ c: fc.constant(c), schedule: fc.constant(schedule), times: fc.array(arbStationTime(schedule), { minLength: 1, maxLength: 20 }) });
});

describe("block grid", () => {
  it("Property 6: the DJ persona and the theme on air come from the block containing the item's start", () => {
    fc.assert(
      fc.property(arbCase, ({ c, schedule, times }) => {
        const intervals = resolveBlockIntervals(c.inputs.scheduleDate, c.inputs.blockConfig);
        const block = (id: string) => c.config.blocks.find((b) => b.id === id)!;
        const themes = blockThemesOf(c.config);

        for (const it of schedule.items) {
          const id = blockAt(it.startMs, intervals);
          ok(it.blockId === id, () => `${it.id}: block ${it.blockId}, blockAt says ${id}`);
          ok(id === c.oracle.blockAt(it.startMs), () => `${it.id}: blockAt says ${id}, the starts say ${c.oracle.blockAt(it.startMs)}`);
          if (it.type === "dj") ok(it.personaId === block(id).personaId, () => `${it.id}: persona ${it.personaId} on ${id}`);
        }

        for (const t of times) {
          const np = resolvePlayback(schedule, t, new Set());
          const id = blockAt(np.item.startMs, intervals);
          ok(np.blockId === id, () => `${new Date(t).toISOString()}: on air ${np.blockId}, blockAt says ${id}`);
          if (np.item.type === "dj") ok(np.personaId === block(id).personaId, () => `${new Date(t).toISOString()}: persona ${np.personaId} on ${id}`);
          ok(activeTheme(np, true, themes) === block(id).themeName, () => `${new Date(t).toISOString()}: theme ${activeTheme(np, true, themes)} on ${id}`);
          ok(activeTheme(np, false, themes) === c.config.identity.theme, "before the first sync the default theme shows");
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
