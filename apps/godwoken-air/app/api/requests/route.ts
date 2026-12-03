// POST /api/requests: submit a listener request (listener-requests Req 1 to 4).
// Body: { trackFile, displayName, dedication?, listenerToken }, at most 2048 bytes.
import { defaultRequestHandlers } from "./_lib/context";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return defaultRequestHandlers().submit(request);
}
