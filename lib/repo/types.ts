/**
 * Data-access contract. OWNER: Architect.
 *
 * All game code (API routes, scoring, matching) talks to storage only through
 * this interface. Two implementations exist:
 *   - lib/repo/memory.ts   (default; loads data/seed/*.json, keeps plays in RAM)
 *   - lib/repo/postgres.ts (Supabase/Postgres; TODO)
 * Pick one with DATA_BACKEND=memory|postgres (see lib/repo/index.ts).
 *
 * All methods are async so implementations can be swapped freely.
 */
import type {
  Alias,
  AnswerCount,
  Entity,
  IsoDate,
  Play,
  Prompt,
  PromptAnswer,
  ScheduleEntry,
  Submission,
} from "../types";

export type NewSubmission = Omit<Submission, "createdAt">;

export interface GameRepository {
  // --- Reference data -------------------------------------------------------
  getEntity(id: string): Promise<Entity | null>;
  getEntities(ids: readonly string[]): Promise<Entity[]>;
  /** Aliases for the given entities (used to match input against an answer set). */
  getAliases(entityIds: readonly string[]): Promise<Alias[]>;

  getPrompt(id: string): Promise<Prompt | null>;
  /** The frozen valid-answer set for a prompt. SERVER ONLY — never send to clients. */
  getPromptAnswers(promptId: string): Promise<PromptAnswer[]>;

  /** The scheduled prompts for a date, ordered by position. Empty if none. */
  getSchedule(date: IsoDate): Promise<ScheduleEntry[]>;

  // --- Plays ----------------------------------------------------------------
  /** Returns the existing play for (deviceId, date) or creates one. */
  getOrCreatePlay(deviceId: string, date: IsoDate): Promise<Play>;
  getPlay(playId: string): Promise<Play | null>;
  /** All plays for a date (used by end-of-day recompute). */
  getPlaysForDate(date: IsoDate): Promise<Play[]>;
  /** Sets finishedAt (if not already set) and totalScore. */
  finishPlay(playId: string, totalScore: number, finishedAt?: string): Promise<Play>;

  // --- Server-side timer ------------------------------------------------------
  /** Records when the clock for a prompt started; idempotent (returns the first start time). */
  startPrompt(playId: string, promptId: string, startedAt?: string): Promise<string>;
  getPromptStart(playId: string, promptId: string): Promise<string | null>;

  // --- Submissions ------------------------------------------------------------
  addSubmission(submission: NewSubmission): Promise<Submission>;
  getSubmissions(playId: string): Promise<Submission[]>;
  /** Overwrite points/tier of a play's correct submissions (end-of-day recompute). */
  updateSubmissionScore(
    playId: string,
    promptId: string,
    points: number,
    tier: Submission["tier"],
  ): Promise<void>;

  // --- Rarity -----------------------------------------------------------------
  /** Count of correct submissions per entity for a prompt. */
  getAnswerCounts(promptId: string): Promise<AnswerCount[]>;
}
