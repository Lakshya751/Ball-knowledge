// OWNER: Backend agent. Contract: docs/API.md (POST /api/finish FinishRequest -> PlayResult).
import { readDeviceId } from "@/lib/device";
import { handle, json, readJsonObject, stringField } from "@/lib/game/http";
import { finishPlay } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export async function POST(request: Request) {
  const deviceId = await readDeviceId();
  return handle(async () => {
    const body = await readJsonObject(request);
    const input = { playId: stringField(body, "playId") };
    return json(await finishPlay(getRepository(), deviceId, input, new Date()));
  });
}
