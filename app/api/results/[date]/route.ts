// OWNER: Backend agent. Contract: docs/API.md (GET /api/results/:date -> DailyResultsResponse).
import type { NextRequest } from "next/server";
import type { ApiError } from "@/lib/types";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/results/[date]">) {
  const { date } = await ctx.params;
  // TODO(backend): validate date (lib/date.isIsoDate), load recomputed results for this device.
  return Response.json(
    { error: `Not implemented (${date})`, code: "internal" } satisfies ApiError,
    { status: 501 },
  );
}
