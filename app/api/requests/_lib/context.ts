// Request_API context of this app. The handler logic lives in @station/core/lib/requests/server/handlers, which takes
// the station's content as a required input; this module binds it to the committed content, so the route modules
// and the route tests keep one import path (station-template task 4.2).
import {
  LISTENER_TOKEN_HEADER,
  createRequestHandlers as createStationRequestHandlers,
  defaultRequestHandlers as stationRequestHandlers,
  type HandlerDeps as StationHandlerDeps,
  type RequestHandlers,
} from "@station/core/lib/requests/server/handlers";
import { loadCommittedContent, type RequestContent } from "./content";

export { LISTENER_TOKEN_HEADER };
export type { RequestHandlers };

/** The core's dependencies with the content optional: any part left out comes from the committed content. */
export interface HandlerDeps extends Omit<StationHandlerDeps, "content"> {
  content?: Partial<RequestContent>;
}

export function createRequestHandlers(deps: HandlerDeps = {}): RequestHandlers {
  const { content, ...rest } = deps;
  return createStationRequestHandlers({ ...rest, content: { ...loadCommittedContent(), ...content } });
}

/** One process-wide instance on the committed content, shared by every request route module (Req 9.1). */
export function defaultRequestHandlers(): RequestHandlers {
  return stationRequestHandlers(loadCommittedContent);
}
