/**
 * Server-side game orchestration. OWNER: Backend agent. SERVER ONLY.
 *
 * Every function takes the repository, the caller's device id and `now`
 * explicitly, so the whole flow is testable without Next.js. Route handlers in
 * app/api/** are thin wrappers (see lib/game/http.ts).
 *
 * Contract: docs/API.md. Never return answer sets or aliases. The only answer
 * names a client sees before finishing are the up-to-4 "Did you mean" candidates
 * for an ambiguous input, and those always come from the prompt's own answer set.
 */
import { isIsoDate, todayUtc } from "../date";
import { normalize } from "../normalize";
import type { GameRepository } from "../repo/types";
import {
  PROMPT_TIME_LIMIT_SECONDS,
  TIMER_GRACE_MS,
  type AnswerRejectReason,
  type AnswerResponse,
  type DailyResponse,
  type DailyResultsResponse,
  type IsoDate,
  type Play,
  type PlayResult,
  type PromptProgress,
  type PromptResult,
  type ScheduleEntry,
  type StartPromptResponse,
} from "../types";
import { extended, type FinalScore } from "./capabilities";
import { getPromptContext, scorerFor, type PromptContext } from "./context";
import { alreadyFinished, badRequest, noDaily, rateLimited } from "./errors";

/** Max submissions (right or wrong) stored per prompt per play: stops brute-force guessing. */
export const MAX_ATTEMPTS_PER_PROMPT = 30;
/** Max raw input length (characters). */
export const MAX_INPUT_LENGTH = 100;
/** Max "Did you mean" candidates returned for an ambiguous input. */
export const MAX_CANDIDATES = 4;
/** Popular answers revealed per prompt on results. */
export const TOP_ANSWERS_LIMIT = 10;

const TIME_LIMIT_MS = PROMPT_TIME_LIMIT_SECONDS * 1000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function requireSchedule(repo: GameRepository, date: IsoDate): Promise<ScheduleEntry[]> {
  const schedule = await repo.getSchedule(date);
  if (schedule.length === 0) throw noDaily();
  return [...schedule].sort((a, b) => a.position - b.position);
}

/** The play, if it exists AND belongs to this device (otherwise "unknown play"). */
async function requirePlay(
  repo: GameRepository,
  deviceId: string | null,
  playId: string,
): Promise<Play> {
  const play = deviceId ? await repo.getPlay(playId) : null;
  if (!play || play.deviceId !== deviceId) throw badRequest("Unknown play");
  return play;
}

async function requirePromptInPlay(
  repo: GameRepository,
  play: Play,
  promptId: string,
): Promise<{ entry: ScheduleEntry; ctx: PromptContext }> {
  const schedule = await repo.getSchedule(play.date);
  const entry = schedule.find((s) => s.promptId === promptId);
  if (!entry) throw badRequest("Prompt is not part of this daily");
  const ctx = await getPromptContext(repo, promptId);
  if (!ctx) throw badRequest("Prompt is not part of this daily");
  return { entry, ctx };
}

const msRemainingAt = (startedAt: string, now: Date) =>
  Math.max(0, TIME_LIMIT_MS - (now.getTime() - Date.parse(startedAt)));

const msElapsedAt = (startedAt: string, now: Date) =>
  Math.max(0, Math.round(now.getTime() - Date.parse(startedAt)));

const isTimedOut = (startedAt: string, now: Date) =>
  now.getTime() - Date.parse(startedAt) > TIME_LIMIT_MS + TIMER_GRACE_MS;

/**
 * Starts the clock, unless the play's day is over: after midnight UTC, prompts
 * already started may still be answered within their timer, but new ones may
 * not be started (the day's popular answers are public by then).
 */
async function ensureStarted(
  repo: GameRepository,
  play: Play,
  promptId: string,
  now: Date,
): Promise<string> {
  const existing = await repo.getPromptStart(play.id, promptId);
  if (existing) return existing;
  if (play.date < todayUtc(now)) throw alreadyFinished("This daily is over");
  return repo.startPrompt(play.id, promptId, now.toISOString());
}

// ---------------------------------------------------------------------------
// GET /api/daily
// ---------------------------------------------------------------------------

export async function getDaily(
  repo: GameRepository,
  deviceId: string,
  now: Date = new Date(),
): Promise<DailyResponse> {
  const date = todayUtc(now);
  const schedule = await requireSchedule(repo, date);
  const prompts = await Promise.all(schedule.map((s) => repo.getPrompt(s.promptId)));
  const play = await repo.getOrCreatePlay(deviceId, date);
  const progress = await playProgress(repo, play, schedule, now);
  return {
    date,
    playId: play.id,
    finished: play.finishedAt !== null,
    progress,
    prompts: schedule.flatMap((s, i) => {
      const p = prompts[i];
      return p
        ? [{ id: p.id, text: p.text, position: s.position, timeLimitSeconds: PROMPT_TIME_LIMIT_SECONDS }]
        : [];
    }),
  };
}

/**
 * Where each prompt of a play stands, so a reloaded client can resume exactly:
 * scored prompts are never replayed, an active prompt keeps its running clock.
 */
export async function playProgress(
  repo: GameRepository,
  play: Play,
  schedule: readonly ScheduleEntry[],
  now: Date,
): Promise<PromptProgress[]> {
  const submissions = await repo.getSubmissions(play.id);
  return Promise.all(
    schedule.map(async (entry): Promise<PromptProgress> => {
      const subs = submissions.filter((s) => s.promptId === entry.promptId);
      const hit = subs.find((s) => s.isCorrect);
      const base = { promptId: entry.promptId, position: entry.position, attempts: subs.length };
      if (hit) {
        const ctx = hit.entityId ? await getPromptContext(repo, entry.promptId) : null;
        return {
          ...base,
          status: "scored",
          points: hit.points,
          tier: hit.tier,
          canonicalName: (hit.entityId && ctx?.entities.get(hit.entityId)?.canonicalName) || hit.rawInput,
          msRemaining: null,
        };
      }
      const startedAt = await repo.getPromptStart(play.id, entry.promptId);
      const left = startedAt ? msRemainingAt(startedAt, now) : null;
      const status: PromptProgress["status"] = !startedAt
        ? "unstarted"
        : left === 0 || subs.length >= MAX_ATTEMPTS_PER_PROMPT || play.finishedAt
          ? "missed"
          : "active";
      return {
        ...base,
        status,
        points: 0,
        tier: null,
        canonicalName: null,
        msRemaining: status === "active" ? left : null,
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// POST /api/start
// ---------------------------------------------------------------------------

export interface StartInput {
  playId: string;
  promptId: string;
}

export async function startPrompt(
  repo: GameRepository,
  deviceId: string | null,
  input: StartInput,
  now: Date = new Date(),
): Promise<StartPromptResponse> {
  const play = await requirePlay(repo, deviceId, input.playId);
  if (play.finishedAt) throw alreadyFinished();
  await requirePromptInPlay(repo, play, input.promptId);
  const startedAt = await ensureStarted(repo, play, input.promptId, now);
  return { promptId: input.promptId, startedAt, msRemaining: msRemainingAt(startedAt, now) };
}

// ---------------------------------------------------------------------------
// POST /api/answer
// ---------------------------------------------------------------------------

export interface AnswerInput {
  playId: string;
  promptId: string;
  input: string;
}

type Judgement =
  | { correct: true; entityId: string }
  | { correct: false; entityId: string | null; reason: AnswerRejectReason; candidates?: string[] };

/**
 * "Did you mean" names for an ambiguous exact-stage match: only when every
 * candidate is in the prompt's answer set (so nothing outside it leaks), most
 * popular first, capped at MAX_CANDIDATES.
 */
export function ambiguityCandidates(
  ctx: Pick<PromptContext, "matcher">,
  entities: ReadonlyArray<{ id: string; canonicalName: string }>,
): string[] | undefined {
  if (entities.length < 2 || !entities.every((e) => ctx.matcher.has(e.id))) return undefined;
  return [...new Set(entities.map((e) => e.canonicalName))].slice(0, MAX_CANDIDATES);
}

async function judge(repo: GameRepository, ctx: PromptContext, raw: string): Promise<Judgement> {
  const exact = ctx.matcher.matchExact(raw);
  if (exact.status === "matched") return { correct: true, entityId: exact.entity.id };
  if (exact.status === "ambiguous") {
    const candidates = ambiguityCandidates(ctx, exact.entities);
    return { correct: false, entityId: null, reason: "ambiguous", ...(candidates ? { candidates } : {}) };
  }

  // A real football name that is not in this answer set is wrong, even if it
  // is a typo away from a valid answer ("Kane" must not fuzzy-match "Kaká").
  const lookup = extended(repo).findEntityIdsByName;
  const normalized = normalize(raw);
  if (lookup && normalized) {
    const ids = await lookup.call(repo, normalized);
    const outside = ids.filter((id) => !ctx.matcher.has(id));
    if (outside.length > 0) {
      return {
        correct: false,
        entityId: outside.length === 1 ? outside[0] : null,
        reason: "not-in-answer-set",
      };
    }
  }

  const fuzzy = ctx.matcher.matchFuzzy(raw);
  if (fuzzy.status === "matched") return { correct: true, entityId: fuzzy.entity.id };
  if (fuzzy.status === "ambiguous") return { correct: false, entityId: null, reason: "ambiguous" };
  return { correct: false, entityId: null, reason: "unrecognized" };
}

export async function submitAnswer(
  repo: GameRepository,
  deviceId: string | null,
  input: AnswerInput,
  now: Date = new Date(),
): Promise<AnswerResponse> {
  const raw = input.input.trim();
  if (!raw) throw badRequest("input must not be empty");
  if (raw.length > MAX_INPUT_LENGTH) throw badRequest(`input is longer than ${MAX_INPUT_LENGTH} characters`);

  const play = await requirePlay(repo, deviceId, input.playId);
  if (play.finishedAt) throw alreadyFinished();
  const { ctx } = await requirePromptInPlay(repo, play, input.promptId);
  const startedAt = await ensureStarted(repo, play, input.promptId, now);
  const msRemaining = msRemainingAt(startedAt, now);
  const msElapsed = msElapsedAt(startedAt, now);

  const previous = (await repo.getSubmissions(play.id)).filter((s) => s.promptId === input.promptId);
  if (previous.some((s) => s.isCorrect)) {
    return { correct: false, alreadyUsed: true, points: 0, tier: null, msRemaining };
  }
  if (previous.length >= MAX_ATTEMPTS_PER_PROMPT) {
    throw rateLimited("Too many attempts for this prompt");
  }

  const base = { playId: play.id, promptId: input.promptId, rawInput: raw, msElapsed };

  if (isTimedOut(startedAt, now)) {
    await repo.addSubmission({ ...base, entityId: null, isCorrect: false, points: 0, tier: null });
    return { correct: false, timedOut: true, points: 0, tier: null, msRemaining: 0 };
  }

  const verdict = await judge(repo, ctx, raw);
  if (!verdict.correct) {
    await repo.addSubmission({
      ...base,
      entityId: verdict.entityId,
      isCorrect: false,
      points: 0,
      tier: null,
    });
    return {
      correct: false,
      points: 0,
      tier: null,
      msRemaining,
      reason: verdict.reason,
      ...(verdict.candidates ? { candidates: verdict.candidates } : {}),
    };
  }

  // Provisional score, counting this answer itself.
  const scorer = await scorerFor(repo, ctx);
  const { points, tier } = scorer.score(verdict.entityId, 1);
  try {
    await repo.addSubmission({ ...base, entityId: verdict.entityId, isCorrect: true, points, tier });
  } catch (err) {
    // Lost a race with a concurrent correct answer (one-correct-per-prompt constraint).
    const again = await repo.getSubmissions(play.id);
    if (again.some((s) => s.promptId === input.promptId && s.isCorrect)) {
      return { correct: false, alreadyUsed: true, points: 0, tier: null, msRemaining };
    }
    throw err;
  }
  return {
    correct: true,
    canonicalName: ctx.entities.get(verdict.entityId)?.canonicalName,
    points,
    tier,
    msRemaining,
  };
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

interface DayScoring {
  date: IsoDate;
  final: boolean;
  prompts: Array<{
    entry: ScheduleEntry;
    ctx: PromptContext;
    scorer: Awaited<ReturnType<typeof scorerFor>>;
  }>;
}

/**
 * Current scoring state of a day. Points are always derived from the latest
 * answer counts, so results are consistent with the end-of-day recompute.
 * A day is final once it is over (date < today UTC).
 */
async function dayScoring(repo: GameRepository, date: IsoDate, now: Date): Promise<DayScoring> {
  const schedule = await requireSchedule(repo, date);
  const prompts = await Promise.all(
    schedule.map(async (entry) => {
      const ctx = await getPromptContext(repo, entry.promptId);
      if (!ctx) return null;
      return { entry, ctx, scorer: await scorerFor(repo, ctx) };
    }),
  );
  return {
    date,
    final: date < todayUtc(now),
    prompts: prompts.filter((p): p is NonNullable<typeof p> => p !== null),
  };
}

async function playResult(repo: GameRepository, play: Play, day: DayScoring): Promise<PlayResult> {
  const submissions = await repo.getSubmissions(play.id);
  const results: PromptResult[] = day.prompts.map(({ entry, ctx, scorer }) => {
    const hit = submissions.find((s) => s.promptId === entry.promptId && s.isCorrect && s.entityId);
    if (!hit?.entityId) {
      return {
        promptId: entry.promptId,
        position: entry.position,
        text: ctx.prompt.text,
        correct: false,
        canonicalName: null,
        points: 0,
        tier: null,
        share: null,
      };
    }
    const score = scorer.score(hit.entityId);
    return {
      promptId: entry.promptId,
      position: entry.position,
      text: ctx.prompt.text,
      correct: true,
      canonicalName: ctx.entities.get(hit.entityId)?.canonicalName ?? null,
      points: score.points,
      tier: score.tier,
      share: score.share,
    };
  });
  return {
    playId: play.id,
    date: play.date,
    totalScore: results.reduce((sum, r) => sum + r.points, 0),
    final: day.final,
    results,
  };
}

// ---------------------------------------------------------------------------
// POST /api/finish
// ---------------------------------------------------------------------------

export async function finishPlay(
  repo: GameRepository,
  deviceId: string | null,
  input: { playId: string },
  now: Date = new Date(),
): Promise<PlayResult> {
  const play = await requirePlay(repo, deviceId, input.playId);
  const day = await dayScoring(repo, play.date, now);
  const result = await playResult(repo, play, day);
  await repo.finishPlay(play.id, result.totalScore, play.finishedAt ?? now.toISOString());
  return result;
}

// ---------------------------------------------------------------------------
// GET /api/results/:date
// ---------------------------------------------------------------------------

export async function findPlay(
  repo: GameRepository,
  deviceId: string,
  date: IsoDate,
): Promise<Play | null> {
  const ext = extended(repo);
  if (ext.findPlay) return ext.findPlay(deviceId, date);
  return (await repo.getPlaysForDate(date)).find((p) => p.deviceId === deviceId) ?? null;
}

export async function getResults(
  repo: GameRepository,
  deviceId: string | null,
  date: string,
  now: Date = new Date(),
): Promise<DailyResultsResponse> {
  if (!isIsoDate(date)) throw badRequest("date must be YYYY-MM-DD");
  // Never reveal future prompts.
  if (date > todayUtc(now)) throw badRequest("date is in the future");
  const day = await dayScoring(repo, date, now);
  const play = deviceId ? await findPlay(repo, deviceId, date) : null;
  const playRes = play ? await playResult(repo, play, day) : null;
  const reveal = day.final || !!play?.finishedAt;
  return {
    date,
    final: day.final,
    play: playRes,
    prompts: day.prompts.map(({ entry, ctx, scorer }) => ({
      promptId: entry.promptId,
      position: entry.position,
      text: ctx.prompt.text,
      totalAnswers: scorer.total,
      topAnswers: reveal
        ? scorer.top(TOP_ANSWERS_LIMIT).flatMap((t) => {
            const name = ctx.entities.get(t.entityId)?.canonicalName;
            return name ? [{ canonicalName: name, share: t.share, tier: t.tier }] : [];
          })
        : [],
    })),
  };
}

// ---------------------------------------------------------------------------
// End-of-day recompute
// ---------------------------------------------------------------------------

export interface RecomputeSummary {
  date: IsoDate;
  prompts: number;
  scoredAnswers: number;
  plays: number;
}

/**
 * Finalize a day: refresh counters, recompute every correct submission's
 * points/tier from the final counts (prior blend included), update every
 * play's total and close unfinished plays. Idempotent.
 */
export async function recomputeDay(
  repo: GameRepository,
  date: IsoDate,
  now: Date = new Date(),
): Promise<RecomputeSummary> {
  const ext = extended(repo);
  if (ext.refreshAnswerCounts) await ext.refreshAnswerCounts();
  const schedule = await repo.getSchedule(date);
  const day: DayScoring = { date, final: true, prompts: [] };
  for (const entry of schedule) {
    const ctx = await getPromptContext(repo, entry.promptId);
    if (ctx) day.prompts.push({ entry, ctx, scorer: await scorerFor(repo, ctx) });
  }

  const scores: FinalScore[] = [];
  for (const { entry, scorer } of day.prompts) {
    for (const t of scorer.top(Number.MAX_SAFE_INTEGER)) {
      scores.push({ promptId: entry.promptId, entityId: t.entityId, points: t.points, tier: t.tier });
    }
  }
  const finishedAt = now.toISOString();

  if (ext.finalizeDay) {
    const plays = await ext.finalizeDay(date, scores, finishedAt);
    return { date, prompts: day.prompts.length, scoredAnswers: scores.length, plays };
  }

  const byKey = new Map(scores.map((s) => [`${s.promptId}|${s.entityId}`, s]));
  const plays = await repo.getPlaysForDate(date);
  for (const play of plays) {
    const subs = await repo.getSubmissions(play.id);
    let total = 0;
    for (const s of subs) {
      if (!s.isCorrect || !s.entityId) continue;
      const fs = byKey.get(`${s.promptId}|${s.entityId}`);
      if (!fs) continue;
      await repo.updateSubmissionScore(play.id, s.promptId, fs.points, fs.tier);
      total += fs.points;
    }
    await repo.finishPlay(play.id, total, play.finishedAt ?? finishedAt);
  }
  return { date, prompts: day.prompts.length, scoredAnswers: scores.length, plays: plays.length };
}

/** The UTC date before `now` (the day the nightly job finalizes). */
export function previousUtcDate(now: Date = new Date()): IsoDate {
  return todayUtc(new Date(now.getTime() - 24 * 60 * 60 * 1000));
}
