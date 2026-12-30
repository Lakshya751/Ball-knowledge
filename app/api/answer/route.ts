// OWNER: Backend agent. Contract: docs/API.md (POST /api/answer AnswerRequest -> AnswerResponse).
import type { ApiError } from "@/lib/types";

export async function POST() {
  // TODO(backend): enforce server timer, matchAnswer against answer set, record submission, provisional score.
  return Response.json({ error: "Not implemented", code: "internal" } satisfies ApiError, {
    status: 501,
  });
}
