// OWNER: Backend agent. Contract: docs/API.md (POST /api/start -> StartPromptResponse).
import { readDeviceId } from "@/lib/device";
import { handle, json, readJsonObject, stringField } from "@/lib/game/http";
import { startPrompt } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export async function POST(request: Request) {
  const deviceId = await readDeviceId();
  return handle(async () => {
    const body = await readJsonObject(request);
    const input = { playId: stringField(body, "playId"), promptId: stringField(body, "promptId") };
    return json(await startPrompt(getRepository(), deviceId, input, new Date()));
  });
}
