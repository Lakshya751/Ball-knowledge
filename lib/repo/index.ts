/**
 * Repository factory. OWNER: Architect.
 * Server-only: import from route handlers / server code, never from client components.
 *
 *   DATA_BACKEND=memory   (default) seed JSON + in-process state, no credentials
 *   DATA_BACKEND=postgres Supabase/Postgres (requires SUPABASE_* env vars)
 */
import { loadSeed, MemoryRepository } from "./memory";
import { PostgresRepository, postgresConfigFromEnv } from "./postgres";
import type { GameRepository } from "./types";

export type { GameRepository, NewSubmission } from "./types";

export type DataBackend = "memory" | "postgres";

export function dataBackend(env: NodeJS.ProcessEnv = process.env): DataBackend {
  const value = (env.DATA_BACKEND ?? "memory").toLowerCase();
  if (value !== "memory" && value !== "postgres") {
    throw new Error(`Unknown DATA_BACKEND "${value}" (expected memory|postgres)`);
  }
  return value;
}

export function createRepository(env: NodeJS.ProcessEnv = process.env): GameRepository {
  if (dataBackend(env) === "postgres") {
    return new PostgresRepository(postgresConfigFromEnv(env));
  }
  return new MemoryRepository(loadSeed(), {
    scheduleFallback: env.MEMORY_SCHEDULE_FALLBACK !== "false",
  });
}

// Keep one instance per server process (survives Next.js dev hot reloads).
const globalForRepo = globalThis as unknown as { __bkRepo?: GameRepository };

export function getRepository(): GameRepository {
  globalForRepo.__bkRepo ??= createRepository();
  return globalForRepo.__bkRepo;
}

/** Test helper: replace or reset the singleton. */
export function setRepository(repo: GameRepository | undefined): void {
  globalForRepo.__bkRepo = repo;
}
