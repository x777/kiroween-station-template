// GET /api/requests/air-log: the shared Air_Log plus server time (listener-requests Req 7.1, 7.2).
import { defaultRequestHandlers } from "../_lib/context";

export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return defaultRequestHandlers().airLog();
}
