// OWNER: Backend agent. Contract: docs/API.md (GET /api/daily -> DailyResponse).
import type { ApiError } from "@/lib/types";

export async function GET() {
  // TODO(backend): resolve device cookie, getOrCreatePlay, map schedule -> DailyPrompt[] (no answers!).
  return Response.json({ error: "Not implemented", code: "internal" } satisfies ApiError, {
    status: 501,
  });
}
