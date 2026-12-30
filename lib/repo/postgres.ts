/**
 * Supabase/Postgres GameRepository. OWNER: Architect (Backend agent may
 * implement the TODOs in its branch; keep the interface unchanged).
 *
 * Schema: supabase/migrations/0001_init.sql. Uses the SERVICE ROLE key from
 * the server only (RLS blocks the anon key from every table).
 *
 * TODO(backend): add `@supabase/supabase-js` (or `postgres`) and implement.
 */
import type { GameRepository } from "./types";

export interface PostgresConfig {
  url: string;
  serviceRoleKey: string;
}

export function postgresConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PostgresConfig {
  const url = env.SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "DATA_BACKEND=postgres requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (see .env.example)",
    );
  }
  return { url, serviceRoleKey };
}

function notImplemented(method: string): never {
  throw new Error(`PostgresRepository.${method} is not implemented yet (use DATA_BACKEND=memory)`);
}

export class PostgresRepository implements GameRepository {
  constructor(readonly config: PostgresConfig) {}

  getEntity: GameRepository["getEntity"] = async () => notImplemented("getEntity");
  getEntities: GameRepository["getEntities"] = async () => notImplemented("getEntities");
  getAliases: GameRepository["getAliases"] = async () => notImplemented("getAliases");
  getPrompt: GameRepository["getPrompt"] = async () => notImplemented("getPrompt");
  getPromptAnswers: GameRepository["getPromptAnswers"] = async () =>
    notImplemented("getPromptAnswers");
  getSchedule: GameRepository["getSchedule"] = async () => notImplemented("getSchedule");
  getOrCreatePlay: GameRepository["getOrCreatePlay"] = async () =>
    notImplemented("getOrCreatePlay");
  getPlay: GameRepository["getPlay"] = async () => notImplemented("getPlay");
  getPlaysForDate: GameRepository["getPlaysForDate"] = async () =>
    notImplemented("getPlaysForDate");
  finishPlay: GameRepository["finishPlay"] = async () => notImplemented("finishPlay");
  startPrompt: GameRepository["startPrompt"] = async () => notImplemented("startPrompt");
  getPromptStart: GameRepository["getPromptStart"] = async () => notImplemented("getPromptStart");
  addSubmission: GameRepository["addSubmission"] = async () => notImplemented("addSubmission");
  getSubmissions: GameRepository["getSubmissions"] = async () => notImplemented("getSubmissions");
  updateSubmissionScore: GameRepository["updateSubmissionScore"] = async () =>
    notImplemented("updateSubmissionScore");
  getAnswerCounts: GameRepository["getAnswerCounts"] = async () =>
    notImplemented("getAnswerCounts");
}
