// The Request_API content of this app: the station's request content from src/station.ts, which createStation
// builds from the committed config and content (station-template task 9.2), so the route handlers and the radio read
// one parse of the same files. The RequestContent shape belongs to the core's request handlers
// (@station/core/lib/requests/server/handlers).
import type { RequestContent } from "@station/core/lib/requests/server/handlers";
import { station } from "@/station";

export type { RequestContent };

export function loadCommittedContent(): RequestContent {
  return station.requests;
}
