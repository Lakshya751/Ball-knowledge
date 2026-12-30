// OWNER: Backend agent. Contract: docs/API.md (GET /api/daily -> DailyResponse).
import { getOrCreateDeviceId } from "@/lib/device";
import { handle, json } from "@/lib/game/http";
import { getDaily } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export async function GET() {
  // Read request-time data outside handle(): during `next build` the prerender
  // bail-out is signalled by a rejection that must not be caught and logged.
  const deviceId = await getOrCreateDeviceId();
  return handle(async () => {
    return json(await getDaily(getRepository(), deviceId, new Date()));
  });
}
