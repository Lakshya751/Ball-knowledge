// OWNER: Backend agent. Contract: docs/API.md (POST /api/finish FinishRequest -> PlayResult).
import type { ApiError } from "@/lib/types";

export async function POST() {
  // TODO(backend): mark play finished, compute total, return PlayResult.
  return Response.json({ error: "Not implemented", code: "internal" } satisfies ApiError, {
    status: 501,
  });
}
