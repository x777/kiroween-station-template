// The Request_API of this app: the core's request handlers on this station's own content, from src/station.ts. The
// handler logic lives in @station/core/lib/requests/server/handlers, which takes the content as an input, so the radio
// and the routes read one parse of the same files.
import { defaultRequestHandlers as stationRequestHandlers, type RequestHandlers } from "@station/core/lib/requests/server/handlers";
import { station } from "@/station";

/** One process-wide instance on the station's content, shared by every request route module (listener-requests Req 9.1). */
export function defaultRequestHandlers(): RequestHandlers {
  return stationRequestHandlers(() => station.requests);
}
