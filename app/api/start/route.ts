// OWNER: Backend agent. Contract: docs/API.md (POST /api/start -> StartPromptResponse).
import type { ApiError } from "@/lib/types";

export async function POST() {
  // TODO(backend): validate play/prompt, repo.startPrompt (idempotent), return msRemaining.
  return Response.json({ error: "Not implemented", code: "internal" } satisfies ApiError, {
    status: 501,
  });
}
