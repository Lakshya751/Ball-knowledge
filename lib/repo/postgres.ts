/**
 * Supabase/Postgres GameRepository. OWNER: Architect (implemented by the
 * Backend agent; the GameRepository interface is unchanged). SERVER ONLY.
 *
 * Schema: supabase/migrations/0001_init.sql + 0002_live_counts_and_finalize.sql.
 * Uses the SERVICE ROLE key (RLS blocks the anon key from every table), so this
 * module must never be imported by client components.
 *
 * Notes
 *  - Supabase caps a response at 1000 rows: list reads paginate with .range().
 *  - `.in()` filters go in the URL: id lists are chunked.
 *  - One play per (device, date) and one correct submission per (play, prompt)
 *    are enforced by unique indexes; we rely on them instead of read-then-write.
 *  - Live answer counts come from `answer_tallies`, kept exact by a trigger
 *    (atomic upsert-increment per correct submission). See migration 0002.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Alias,
  AnswerCount,
  Entity,
  EntityKind,
  IsoDate,
  Play,
  Prompt,
  PromptAnswer,
  ScheduleEntry,
  Submission,
  Tier,
} from "../types";
import type { GameRepository, NewSubmission } from "./types";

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

export function createServiceClient(config: PostgresConfig): SupabaseClient {
  return createClient(config.url, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// ---------------------------------------------------------------------------
// Row shapes (snake_case, as returned by PostgREST)
// ---------------------------------------------------------------------------
export interface EntityRow {
  id: string;
  kind: EntityKind;
  canonical_name: string;
  normalized_name: string;
  wikidata_id: string | null;
  popularity: number | string;
}
export interface AliasRow {
  entity_id: string;
  alias: string;
  normalized_alias: string;
}
export interface PromptRow {
  id: string;
  text: string;
  category: string;
  difficulty: number;
  created_at: string;
}
export interface PromptAnswerRow {
  prompt_id: string;
  entity_id: string;
  prior_weight: number | string;
}
export interface ScheduleRow {
  date: string;
  position: number;
  prompt_id: string;
}
export interface PlayRow {
  id: string;
  device_id: string;
  date: string;
  started_at: string;
  finished_at: string | null;
  total_score: number | null;
}
export interface SubmissionRow {
  play_id: string;
  prompt_id: string;
  raw_input: string;
  entity_id: string | null;
  is_correct: boolean;
  points: number;
  tier: Tier | null;
  ms_elapsed: number;
  created_at: string;
}
export interface TallyRow {
  prompt_id: string;
  entity_id: string;
  count: number | string;
}

/** Postgres timestamptz text -> canonical ISO string ("…Z", millisecond precision). */
export const toIso = (ts: string) => new Date(ts).toISOString();

export const mapEntity = (r: EntityRow): Entity => ({
  id: r.id,
  kind: r.kind,
  canonicalName: r.canonical_name,
  normalizedName: r.normalized_name,
  wikidataId: r.wikidata_id,
  popularity: Number(r.popularity) || 0,
});
export const mapAlias = (r: AliasRow): Alias => ({
  entityId: r.entity_id,
  alias: r.alias,
  normalizedAlias: r.normalized_alias,
});
export const mapPrompt = (r: PromptRow): Prompt => ({
  id: r.id,
  text: r.text,
  category: r.category,
  difficulty: r.difficulty as Prompt["difficulty"],
  createdAt: toIso(r.created_at),
});
export const mapPromptAnswer = (r: PromptAnswerRow): PromptAnswer => ({
  promptId: r.prompt_id,
  entityId: r.entity_id,
  priorWeight: Number(r.prior_weight),
});
export const mapSchedule = (r: ScheduleRow): ScheduleEntry => ({
  date: r.date,
  position: r.position,
  promptId: r.prompt_id,
});
export const mapPlay = (r: PlayRow): Play => ({
  id: r.id,
  deviceId: r.device_id,
  date: r.date,
  startedAt: toIso(r.started_at),
  finishedAt: r.finished_at ? toIso(r.finished_at) : null,
  totalScore: r.total_score,
});
export const mapSubmission = (r: SubmissionRow): Submission => ({
  playId: r.play_id,
  promptId: r.prompt_id,
  rawInput: r.raw_input,
  entityId: r.entity_id,
  isCorrect: r.is_correct,
  points: r.points,
  tier: r.tier,
  msElapsed: r.ms_elapsed,
  createdAt: toIso(r.created_at),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
interface PgError {
  message: string;
  code?: string;
}
interface PgResult<T> {
  data: T | null;
  error: PgError | null;
}

export const PAGE_SIZE = 1000;
export const IN_CHUNK = 150;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function unwrap<T>(res: PgResult<T>, what: string): T {
  if (res.error) {
    const err = new Error(`Postgres ${what} failed: ${res.error.message}`) as Error & {
      code?: string;
    };
    err.code = res.error.code;
    throw err;
  }
  return res.data as T;
}

/** Fetch every page of an ordered query (Supabase returns at most 1000 rows per request). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<PgResult<T[]>>,
  what: string,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const data = unwrap(await page(from, from + pageSize - 1), what) ?? [];
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

const UNIQUE_VIOLATION = "23505";
const SUBMISSION_COLS =
  "play_id, prompt_id, raw_input, entity_id, is_correct, points, tier, ms_elapsed, created_at";
const PLAY_COLS = "id, device_id, date, started_at, finished_at, total_score";

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------
export class PostgresRepository implements GameRepository {
  readonly db: SupabaseClient;

  constructor(
    readonly config: PostgresConfig,
    client?: SupabaseClient,
  ) {
    this.db = client ?? createServiceClient(config);
  }

  // --- Reference data -------------------------------------------------------
  async getEntity(id: string) {
    const res = await this.db
      .from("entities")
      .select("id, kind, canonical_name, normalized_name, wikidata_id, popularity")
      .eq("id", id)
      .maybeSingle();
    const row = unwrap(res as PgResult<EntityRow>, "getEntity");
    return row ? mapEntity(row) : null;
  }

  async getEntities(ids: readonly string[]) {
    const unique = [...new Set(ids)];
    const rows = await Promise.all(
      chunk(unique, IN_CHUNK).map(async (part) => {
        const res = await this.db
          .from("entities")
          .select("id, kind, canonical_name, normalized_name, wikidata_id, popularity")
          .in("id", part);
        return unwrap(res as PgResult<EntityRow[]>, "getEntities") ?? [];
      }),
    );
    const byId = new Map(rows.flat().map((r) => [r.id, mapEntity(r)]));
    return unique.map((id) => byId.get(id)).filter((e): e is Entity => !!e);
  }

  async getAliases(entityIds: readonly string[]) {
    const unique = [...new Set(entityIds)];
    const rows = await Promise.all(
      chunk(unique, IN_CHUNK).map((part) =>
        fetchAll<AliasRow>(
          (from, to) =>
            this.db
              .from("aliases")
              .select("entity_id, alias, normalized_alias")
              .in("entity_id", part)
              .order("id")
              .range(from, to) as PromiseLike<PgResult<AliasRow[]>>,
          "getAliases",
        ),
      ),
    );
    return rows.flat().map(mapAlias);
  }

  async getPrompt(id: string) {
    const res = await this.db
      .from("prompts")
      .select("id, text, category, difficulty, created_at")
      .eq("id", id)
      .maybeSingle();
    const row = unwrap(res as PgResult<PromptRow>, "getPrompt");
    return row ? mapPrompt(row) : null;
  }

  async getPromptAnswers(promptId: string) {
    const rows = await fetchAll<PromptAnswerRow>(
      (from, to) =>
        this.db
          .from("prompt_answers")
          .select("prompt_id, entity_id, prior_weight")
          .eq("prompt_id", promptId)
          .order("entity_id")
          .range(from, to) as PromiseLike<PgResult<PromptAnswerRow[]>>,
      "getPromptAnswers",
    );
    return rows.map(mapPromptAnswer);
  }

  async getSchedule(date: IsoDate) {
    const res = await this.db
      .from("daily_schedule")
      .select("date, position, prompt_id")
      .eq("date", date)
      .order("position");
    return (unwrap(res as PgResult<ScheduleRow[]>, "getSchedule") ?? []).map(mapSchedule);
  }

  // --- Plays ----------------------------------------------------------------
  async getOrCreatePlay(deviceId: string, date: IsoDate) {
    // Insert-if-absent; the unique (device_id, date) index makes concurrent calls safe.
    const ins = await this.db
      .from("plays")
      .upsert({ device_id: deviceId, date }, { onConflict: "device_id,date", ignoreDuplicates: true });
    unwrap(ins as PgResult<unknown>, "getOrCreatePlay(insert)");
    const play = await this.findPlay(deviceId, date);
    if (!play) throw new Error("Postgres getOrCreatePlay failed: play not found after insert");
    return play;
  }

  async getPlay(playId: string) {
    // plays.id is a uuid: a malformed id would be a Postgres error, so treat it as "not found".
    if (!/^[0-9a-f-]{36}$/i.test(playId)) return null;
    const res = await this.db.from("plays").select(PLAY_COLS).eq("id", playId).maybeSingle();
    const row = unwrap(res as PgResult<PlayRow>, "getPlay");
    return row ? mapPlay(row) : null;
  }

  async getPlaysForDate(date: IsoDate) {
    const rows = await fetchAll<PlayRow>(
      (from, to) =>
        this.db
          .from("plays")
          .select(PLAY_COLS)
          .eq("date", date)
          .order("id")
          .range(from, to) as PromiseLike<PgResult<PlayRow[]>>,
      "getPlaysForDate",
    );
    return rows.map(mapPlay);
  }

  async finishPlay(playId: string, totalScore: number, finishedAt?: string) {
    const at = finishedAt ?? new Date().toISOString();
    unwrap(
      (await this.db
        .from("plays")
        .update({ total_score: totalScore })
        .eq("id", playId)) as PgResult<unknown>,
      "finishPlay(total)",
    );
    unwrap(
      (await this.db
        .from("plays")
        .update({ finished_at: at })
        .eq("id", playId)
        .is("finished_at", null)) as PgResult<unknown>,
      "finishPlay(finishedAt)",
    );
    const play = await this.getPlay(playId);
    if (!play) throw new Error(`Play not found: ${playId}`);
    return play;
  }

  // --- Timer ----------------------------------------------------------------
  async startPrompt(playId: string, promptId: string, startedAt?: string) {
    const row: Record<string, string> = { play_id: playId, prompt_id: promptId };
    if (startedAt) row.started_at = startedAt;
    unwrap(
      (await this.db
        .from("prompt_starts")
        .upsert(row, { onConflict: "play_id,prompt_id", ignoreDuplicates: true })) as PgResult<unknown>,
      "startPrompt",
    );
    const at = await this.getPromptStart(playId, promptId);
    if (!at) throw new Error("Postgres startPrompt failed: start not found after insert");
    return at;
  }

  async getPromptStart(playId: string, promptId: string) {
    const res = await this.db
      .from("prompt_starts")
      .select("started_at")
      .eq("play_id", playId)
      .eq("prompt_id", promptId)
      .maybeSingle();
    const row = unwrap(res as PgResult<{ started_at: string }>, "getPromptStart");
    return row ? toIso(row.started_at) : null;
  }

  // --- Submissions ------------------------------------------------------------
  async addSubmission(submission: NewSubmission) {
    const res = await this.db
      .from("submissions")
      .insert({
        play_id: submission.playId,
        prompt_id: submission.promptId,
        raw_input: submission.rawInput,
        entity_id: submission.entityId,
        is_correct: submission.isCorrect,
        points: submission.points,
        tier: submission.tier,
        ms_elapsed: submission.msElapsed,
      })
      .select(SUBMISSION_COLS)
      .single();
    if (res.error?.code === UNIQUE_VIOLATION) {
      // Mirrors MemoryRepository: submissions_one_correct_per_prompt.
      throw new Error("Play already has a correct submission for this prompt");
    }
    return mapSubmission(unwrap(res as PgResult<SubmissionRow>, "addSubmission"));
  }

  async getSubmissions(playId: string) {
    const rows = await fetchAll<SubmissionRow>(
      (from, to) =>
        this.db
          .from("submissions")
          .select(SUBMISSION_COLS)
          .eq("play_id", playId)
          .order("id")
          .range(from, to) as PromiseLike<PgResult<SubmissionRow[]>>,
      "getSubmissions",
    );
    return rows.map(mapSubmission);
  }

  async updateSubmissionScore(
    playId: string,
    promptId: string,
    points: number,
    tier: Submission["tier"],
  ) {
    unwrap(
      (await this.db
        .from("submissions")
        .update({ points, tier })
        .eq("play_id", playId)
        .eq("prompt_id", promptId)
        .eq("is_correct", true)) as PgResult<unknown>,
      "updateSubmissionScore",
    );
  }

  // --- Rarity -----------------------------------------------------------------
  async getAnswerCounts(promptId: string) {
    const rows = await fetchAll<TallyRow>(
      (from, to) =>
        this.db
          .from("answer_tallies")
          .select("prompt_id, entity_id, count")
          .eq("prompt_id", promptId)
          .gt("count", 0)
          .order("entity_id")
          .range(from, to) as PromiseLike<PgResult<TallyRow[]>>,
      "getAnswerCounts",
    );
    return rows.map<AnswerCount>((r) => ({
      promptId: r.prompt_id,
      entityId: r.entity_id,
      count: Number(r.count),
    }));
  }

  // --- Optional capabilities (lib/game/capabilities.ts) ----------------------
  async findEntityIdsByName(normalized: string) {
    const [byName, byAlias] = await Promise.all([
      this.db.from("entities").select("id").eq("normalized_name", normalized).limit(50),
      this.db.from("aliases").select("entity_id").eq("normalized_alias", normalized).limit(50),
    ]);
    const a = unwrap(byName as PgResult<Array<{ id: string }>>, "findEntityIdsByName") ?? [];
    const b = unwrap(byAlias as PgResult<Array<{ entity_id: string }>>, "findEntityIdsByName") ?? [];
    return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.entity_id)])];
  }

  async findPlay(deviceId: string, date: IsoDate) {
    const res = await this.db
      .from("plays")
      .select(PLAY_COLS)
      .eq("device_id", deviceId)
      .eq("date", date)
      .maybeSingle();
    const row = unwrap(res as PgResult<PlayRow>, "findPlay");
    return row ? mapPlay(row) : null;
  }

  async refreshAnswerCounts() {
    unwrap((await this.db.rpc("refresh_answer_counts")) as PgResult<unknown>, "refreshAnswerCounts");
  }

  async finalizeDay(
    date: IsoDate,
    scores: Array<{ promptId: string; entityId: string; points: number; tier: Tier }>,
    finishedAt: string,
  ) {
    const res = await this.db.rpc("finalize_day", {
      p_date: date,
      p_scores: scores,
      p_finished_at: finishedAt,
    });
    return Number(unwrap(res as PgResult<number>, "finalizeDay") ?? 0);
  }
}
