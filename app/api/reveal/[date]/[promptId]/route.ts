// OWNER: Backend agent. Contract: docs/API.md (GET /api/reveal/:date/:promptId -> RevealResponse).
import type { NextRequest } from "next/server";
import { readDeviceId } from "@/lib/device";
import { handle, json } from "@/lib/game/http";
import { getReveal } from "@/lib/game/reveal";
import { getRepository } from "@/lib/repo";

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/reveal/[date]/[promptId]">) {
  // Request-time reads stay outside handle() (see app/api/daily/route.ts).
  const deviceId = await readDeviceId();
  const { date, promptId } = await ctx.params;
  return handle(async () => json(await getReveal(getRepository(), deviceId, date, promptId, new Date())));
}
