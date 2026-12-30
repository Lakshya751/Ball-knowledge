// OWNER: Backend agent. Contract: docs/API.md (GET /api/results/:date -> DailyResultsResponse).
import type { NextRequest } from "next/server";
import { readDeviceId } from "@/lib/device";
import { handle, json } from "@/lib/game/http";
import { getResults } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/results/[date]">) {
  // Request-time reads stay outside handle() (see app/api/daily/route.ts).
  const deviceId = await readDeviceId();
  const { date } = await ctx.params;
  return handle(async () => {
    return json(await getResults(getRepository(), deviceId, date, new Date()));
  });
}
