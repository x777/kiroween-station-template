// station-template task 14.6 (Req 2.2): the neutrality guard knows this station's words from station.literals.json, so the
// file must match the config.
import { expect, it } from "vitest";
import { stationLiterals } from "@station/core/lib/config/literals";
import config from "../station.config";
import literals from "../station.literals.json";

it("station.literals.json matches station.config.ts", () => {
  expect(literals, "run npm run station:literals").toEqual(stationLiterals(config));
});
