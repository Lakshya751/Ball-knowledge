/**
 * HTTP glue for app/api/** route handlers. OWNER: Backend agent. SERVER ONLY.
 */
import type { ApiError } from "../types";
import { badRequest, GameError } from "./errors";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** JSON response that is never cached. */
export function json<T>(body: T, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof GameError) return json<ApiError>(err.toBody(), err.status);
  console.error("[api] unexpected error", err);
  return json<ApiError>({ error: "Internal error", code: "internal" }, 500);
}

/** Runs a handler body and maps GameError / unexpected errors onto ApiError responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    return errorResponse(err);
  }
}

/** Max accepted request body size (bytes). */
const MAX_BODY_BYTES = 4 * 1024;

/** Parses a small JSON object body or throws 400. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text().catch(() => {
    throw badRequest("Could not read request body");
  });
  if (text.length > MAX_BODY_BYTES) throw badRequest("Request body too large");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest("Body must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("Body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

/** A required, non-empty string field of at most `max` characters. */
export function stringField(
  body: Record<string, unknown>,
  name: string,
  max = 128,
): string {
  const value = body[name];
  if (typeof value !== "string" || value.length === 0) {
    throw badRequest(`${name} must be a non-empty string`);
  }
  if (value.length > max) throw badRequest(`${name} is too long`);
  return value;
}
