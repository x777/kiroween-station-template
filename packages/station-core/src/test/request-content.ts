// The legacy station's Request_API content for route tests (test-only helper; station-template task 10.4, Req 17.5). The
// route handlers of every app are the same core code, so their baseline tests run on the frozen fixture station and stay
// the same when a live station is re-themed. It is what the app's src/station.ts handed the handlers before the template:
// the fixture config and content through createStation, on the legacy two-block schedule.
import { createStation } from "../lib/config/create-station";
import type { RequestContent } from "../lib/requests/server/handlers";
import { readJson } from "./dj-content";
import { rootStationConfig, rootStationContent } from "./station-config";

let cached: RequestContent | undefined;

/** The legacy station's request content, built once. */
export function legacyRequestContent(): RequestContent {
  cached ??= createStation({
    config: rootStationConfig(),
    content: { ...rootStationContent(), blockConfig: readJson("content/schedule/block-config.json") },
  }).requests;
  return cached;
}
