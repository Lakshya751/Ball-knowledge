/**
 * Shared contracts for Ball Knowledge.
 *
 * OWNER: Architect. Other agents must not change existing types; propose
 * changes in your PR description (small additive optional fields are OK if
 * noted). See docs/OWNERSHIP.md and docs/API.md.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Prompts per daily. */
export const PROMPTS_PER_DAY = 7;

/** Seconds a player has to answer each prompt (server-enforced). */
export const PROMPT_TIME_LIMIT_SECONDS = 20;

/** Grace window (ms) added server-side for network latency. */
export const TIMER_GRACE_MS = 1500;

/** Below this many answers for a prompt, blend real counts with the popularity prior. */
export const PRIOR_BLEND_THRESHOLD = 200;

/** ISO date string "YYYY-MM-DD" (UTC). */
export type IsoDate = string;

// ---------------------------------------------------------------------------
// Domain entities (server-side; mirror supabase/migrations/0001_init.sql)
// ---------------------------------------------------------------------------

export type EntityKind = "player" | "club" | "country" | "competition" | "manager";

export interface Entity {
  /** Stable slug id, e.g. "player:lionel-messi". */
  id: string;
  kind: EntityKind;
  canonicalName: string;
  /** Output of normalize(canonicalName). */
  normalizedName: string;
  wikidataId: string | null;
  /** Non-negative popularity score (e.g. Wikipedia page views). Higher = more famous. */
  popularity: number;
}

export interface Alias {
  entityId: string;
  alias: string;
  /** Output of normalize(alias). */
  normalizedAlias: string;
}

export interface Prompt {
  id: string;
  text: string;
  /** Free-form category, e.g. "club-overlap", "world-cup", "position". */
  category: string;
  /** 1 (easy) .. 5 (hard). */
  difficulty: 1 | 2 | 3 | 4 | 5;
  createdAt: string;
}

/** One valid answer for a prompt (the frozen answer set). SERVER ONLY. */
export interface PromptAnswer {
  promptId: string;
  entityId: string;
  /** Relative weight for the popularity prior (cold start). */
  priorWeight: number;
}

export interface ScheduleEntry {
  date: IsoDate;
  /** 1..7 */
  position: number;
  promptId: string;
}

export interface Play {
  id: string;
  deviceId: string;
  date: IsoDate;
  startedAt: string;
  finishedAt: string | null;
  totalScore: number | null;
}

export interface Submission {
  playId: string;
  promptId: string;
  rawInput: string;
  entityId: string | null;
  isCorrect: boolean;
  points: number;
  tier: Tier | null;
  msElapsed: number;
  createdAt: string;
}

export interface AnswerCount {
  promptId: string;
  entityId: string;
  count: number;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Rarity tiers, most common -> rarest. */
export type Tier = "tap-in" | "header" | "worldie" | "hidden-gem" | "ball-knowledge";

export const TIERS: readonly Tier[] = ["tap-in", "header", "worldie", "hidden-gem", "ball-knowledge"];

export const TIER_LABELS: Record<Tier, string> = {
  "tap-in": "Tap-in",
  header: "Header",
  worldie: "Screamer",
  "hidden-gem": "Top Bin",
  "ball-knowledge": "Ball Knowledge",
};

/**
 * Fixed points per tier (internal ids kept for DB compatibility:
 * worldie = "Screamer", hidden-gem = "Top Bin").
 */
export const TIER_POINTS: Record<Tier, number> = {
  "tap-in": 10,
  header: 40,
  worldie: 65,
  "hidden-gem": 85,
  "ball-knowledge": 100,
};

// ---------------------------------------------------------------------------
// Client-facing API contracts (see docs/API.md). NEVER include answer sets.
// ---------------------------------------------------------------------------

/** What the client sees for a prompt. Contains no answers. */
export interface DailyPrompt {
  id: string;
  text: string;
  /** 1..7 */
  position: number;
  timeLimitSeconds: number;
}

/** Where a prompt stands for this play (GET /api/daily `progress`). */
export type PromptStatus = "unstarted" | "active" | "scored" | "missed";

/** Server-side progress of one prompt in this play, so a reload resumes exactly. */
export interface PromptProgress {
  promptId: string;
  /** 1..7 */
  position: number;
  /**
   * unstarted: clock never started. active: clock running (msRemaining > 0).
   * scored: a correct answer is locked in (never replay it). missed: clock ran
   * out (or attempt cap hit) without a correct answer.
   */
  status: PromptStatus;
  /** Provisional points of the locked-in answer (0 unless scored). */
  points: number;
  tier: Tier | null;
  canonicalName: string | null;
  /** Ms left on the clock for an active prompt, else null. */
  msRemaining: number | null;
  /** Submissions (right or wrong) already used on this prompt. */
  attempts: number;
}

/** GET /api/daily */
export interface DailyResponse {
  date: IsoDate;
  playId: string;
  prompts: DailyPrompt[];
  /** True if this device already finished today's daily. */
  finished: boolean;
  /** Per-prompt progress of this play, in position order (additive, optional). */
  progress?: PromptProgress[];
}

/** POST /api/start request body: starts the server-side clock for one prompt. */
export interface StartPromptRequest {
  playId: string;
  promptId: string;
}

/** POST /api/start response body (idempotent: repeated calls return the original start). */
export interface StartPromptResponse {
  promptId: string;
  startedAt: string;
  msRemaining: number;
}

/** POST /api/answer request body */
export interface AnswerRequest {
  playId: string;
  promptId: string;
  input: string;
}

/** POST /api/answer response body */
export interface AnswerResponse {
  correct: boolean;
  /** Canonical name of the matched entity (only when correct). */
  canonicalName?: string;
  /** True if the player already scored this prompt (or repeated an answer). */
  alreadyUsed?: boolean;
  /** Provisional points (final points are recomputed end of day). 0 when incorrect. */
  points: number;
  tier: Tier | null;
  /** Milliseconds remaining on the server-side clock for this prompt. */
  msRemaining: number;
  /** True if the server clock for this prompt has run out (answer not accepted). */
  timedOut?: boolean;
  /**
   * Why an answer was not accepted (additive, optional; Backend agent):
   *  - "ambiguous": matches several valid answers equally well; be more specific
   *  - "not-in-answer-set": a known football name, but not a valid answer here
   *  - "unrecognized": no known match
   * Absent when correct, alreadyUsed or timedOut.
   */
  reason?: AnswerRejectReason;
  /**
   * With reason "ambiguous" only (additive, optional): up to 4 canonical names
   * the input could mean, ALL from this prompt's answer set (e.g. "Ronaldo" ->
   * "Cristiano Ronaldo", "Ronaldo Nazário"). Submitting one is a normal guess.
   */
  candidates?: string[];
}

export type AnswerRejectReason = "ambiguous" | "not-in-answer-set" | "unrecognized";

/** One prompt's outcome inside a PlayResult. */
export interface PromptResult {
  promptId: string;
  position: number;
  text: string;
  correct: boolean;
  canonicalName: string | null;
  points: number;
  tier: Tier | null;
  /** Share (0..1) of players who gave the same answer. Null if incorrect. */
  share: number | null;
}

/** POST /api/finish response, and per-play part of GET /api/results/:date */
export interface PlayResult {
  playId: string;
  date: IsoDate;
  totalScore: number;
  results: PromptResult[];
  /** True once the end-of-day recompute has run; false = provisional. */
  final: boolean;
}

/** POST /api/finish request body */
export interface FinishRequest {
  playId: string;
}

/** Popular answers for a prompt, revealed on results pages. */
export interface PromptAnswerStat {
  canonicalName: string;
  share: number;
  tier: Tier;
}

/** GET /api/results/:date response */
export interface DailyResultsResponse {
  date: IsoDate;
  final: boolean;
  /** This device's play for the date, if any. */
  play: PlayResult | null;
  prompts: Array<{
    promptId: string;
    position: number;
    text: string;
    totalAnswers: number;
    topAnswers: PromptAnswerStat[];
  }>;
}

/** One accepted answer in the full reveal. */
export interface RevealAnswer {
  entityId: string;
  canonicalName: string;
  tier: Tier;
  /** Fixed tier points (10/40/65/85/100) for this answer right now. */
  points: number;
  /** Blended share used for the tier (0..1). */
  share: number;
  /** Real players who gave this answer (0 if nobody yet). */
  count: number;
}

/**
 * GET /api/reveal/:date/:promptId response: EVERY accepted answer for one
 * prompt. Only served once this device has finished its play for `date`, or
 * for dates before today (UTC); otherwise 403 `not_revealed`.
 */
export interface RevealResponse {
  date: IsoDate;
  promptId: string;
  position: number;
  text: string;
  final: boolean;
  /** Correct answers submitted by all players for this prompt. */
  totalAnswers: number;
  /** The answer this device scored with on this prompt, if any. */
  yourEntityId: string | null;
  /** Sorted by points desc (rarest first), then canonicalName. */
  answers: RevealAnswer[];
}

/** Standard error body for all API routes. */
export interface ApiError {
  error: string;
  code:
    | "bad_request"
    | "not_found"
    | "already_finished"
    | "timed_out"
    | "no_daily"
    | "rate_limited"
    | "unauthorized"
    | "not_revealed"
    | "internal";
}
