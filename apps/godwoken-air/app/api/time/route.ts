// Time_Source for the station clock (Req 1.8, 10.5): server UTC milliseconds only.
// No secrets, no listener data, no per-listener state.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ utcMs: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
