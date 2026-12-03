// GET /api/requests/:id with header x-listener-token: request status (listener-requests Req 5.6, 5.7).
import { defaultRequestHandlers } from "../_lib/context";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  return defaultRequestHandlers().status(request, id);
}
