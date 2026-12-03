// GET /api/requests/catalog: requestable Catalog_Tracks for the request slip (listener-requests Req 2.4).
import { defaultRequestHandlers } from "../_lib/context";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return defaultRequestHandlers().catalog();
}
