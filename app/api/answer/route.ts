// OWNER: Backend agent. Contract: docs/API.md (POST /api/answer AnswerRequest -> AnswerResponse).
import { readDeviceId } from "@/lib/device";
import { handle, json, readJsonObject, stringField } from "@/lib/game/http";
import { submitAnswer } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export async function POST(request: Request) {
  const deviceId = await readDeviceId();
  return handle(async () => {
    const body = await readJsonObject(request);
    const input = {
      playId: stringField(body, "playId"),
      promptId: stringField(body, "promptId"),
      input: stringField(body, "input", 500),
    };
    return json(await submitAnswer(getRepository(), deviceId, input, new Date()));
  });
}
