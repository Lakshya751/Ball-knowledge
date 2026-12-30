/**
 * GET /api/reveal/:date/:promptId — every accepted answer for one prompt.
 * OWNER: Backend agent. SERVER ONLY. Contract: docs/API.md, RevealResponse.
 *
 * The full answer set is the most sensitive thing the server holds, so access
 * is gated here (never in the client):
 *   - date < today (UTC): open to everyone (the day is over);
 *   - otherwise only to the device whose play for `date` is finished.
 *
 * Scores come from the same cached PromptContext (prior) and PromptScorer
 * (live counts) as /api/results, so points/tiers/shares always agree.
 *
 * Cost per request: one getSchedule, one getAnswerCounts, one play lookup and
 * one getSubmissions (only if the play exists). The prompt's answer set,
 * entities and prior are built once per prompt and cached (getPromptContext).
 */
import { isIsoDate, todayUtc } from "../date";
import type { GameRepository } from "../repo/types";
import type { IsoDate, RevealAnswer, RevealResponse } from "../types";
import { getPromptContext, scorerFor } from "./context";
import { badRequest, notFound, notRevealed } from "./errors";
import { findPlay } from "./service";

export async function getReveal(
  repo: GameRepository,
  deviceId: string | null,
  date: string,
  promptId: string,
  now: Date = new Date(),
): Promise<RevealResponse> {
  if (!isIsoDate(date)) throw badRequest("date must be YYYY-MM-DD");
  const today = todayUtc(now);
  if (date > today) throw badRequest("date is in the future");

  const entry = (await repo.getSchedule(date as IsoDate)).find((s) => s.promptId === promptId);
  if (!entry) throw notFound("Prompt is not scheduled on this date");

  const final = date < today;
  const play = deviceId ? await findPlay(repo, deviceId, date) : null;
  if (!final && !play?.finishedAt) throw notRevealed();

  const ctx = await getPromptContext(repo, promptId);
  if (!ctx) throw notFound("Prompt is not scheduled on this date");

  const [scorer, submissions] = await Promise.all([
    scorerFor(repo, ctx),
    play ? repo.getSubmissions(play.id) : Promise.resolve([]),
  ]);
  const yours = submissions.find((s) => s.promptId === promptId && s.isCorrect && s.entityId);

  const answers: RevealAnswer[] = [...ctx.prior.masses.keys()].flatMap((entityId) => {
    const entity = ctx.entities.get(entityId);
    if (!entity) return [];
    const { share, points, tier } = scorer.score(entityId);
    return [{ entityId, canonicalName: entity.canonicalName, tier, points, share, count: scorer.countOf(entityId) }];
  });
  answers.sort((a, b) => b.points - a.points || a.canonicalName.localeCompare(b.canonicalName));

  return {
    date,
    promptId,
    position: entry.position,
    text: ctx.prompt.text,
    final,
    totalAnswers: scorer.total,
    yourEntityId: yours?.entityId ?? null,
    answers,
  };
}
