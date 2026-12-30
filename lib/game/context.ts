/**
 * Per-prompt server context: the frozen answer set, its match index and its
 * popularity prior. Answer sets are frozen once published, so contexts are
 * cached per repository instance (bounded, least recently used evicted).
 */
import { buildPromptMatcher, type AnswerCandidate, type PromptMatcher } from "../matching";
import type { GameRepository } from "../repo/types";
import { priorMasses, PromptScorer } from "../scoring";
import type { Alias, Entity, Prompt } from "../types";

export interface PromptContext {
  prompt: Prompt;
  entities: Map<string, Entity>;
  matcher: PromptMatcher;
  prior: { masses: Map<string, number>; total: number };
}

const MAX_CACHED_PROMPTS = 128;
const caches = new WeakMap<GameRepository, Map<string, Promise<PromptContext | null>>>();

async function buildContext(repo: GameRepository, promptId: string): Promise<PromptContext | null> {
  const prompt = await repo.getPrompt(promptId);
  if (!prompt) return null;
  const answers = await repo.getPromptAnswers(promptId);
  const ids = answers.map((a) => a.entityId);
  const [entityList, aliasList] = await Promise.all([repo.getEntities(ids), repo.getAliases(ids)]);
  const entities = new Map(entityList.map((e) => [e.id, e]));
  const aliasesByEntity = new Map<string, Alias[]>();
  for (const a of aliasList) {
    const list = aliasesByEntity.get(a.entityId) ?? [];
    list.push(a);
    aliasesByEntity.set(a.entityId, list);
  }
  const candidates: AnswerCandidate[] = entityList.map((entity) => ({
    entity,
    aliases: aliasesByEntity.get(entity.id) ?? [],
  }));
  const prior = priorMasses(
    answers.filter((a) => entities.has(a.entityId)),
    (id) => entities.get(id)?.popularity ?? 0,
  );
  return { prompt, entities, matcher: buildPromptMatcher(candidates), prior };
}

export function getPromptContext(
  repo: GameRepository,
  promptId: string,
): Promise<PromptContext | null> {
  let cache = caches.get(repo);
  if (!cache) {
    cache = new Map();
    caches.set(repo, cache);
  }
  const hit = cache.get(promptId);
  if (hit) {
    cache.delete(promptId);
    cache.set(promptId, hit);
    return hit;
  }
  const map = cache;
  const pending = buildContext(repo, promptId).catch((err) => {
    map.delete(promptId);
    throw err;
  });
  map.set(promptId, pending);
  while (map.size > MAX_CACHED_PROMPTS) {
    const oldest = map.keys().next().value as string;
    map.delete(oldest);
  }
  return pending;
}

/** Drop cached contexts for a repository (tests, or after re-seeding). */
export function clearPromptContexts(repo: GameRepository): void {
  caches.delete(repo);
}

/** Scorer for a prompt from the repository's current answer counts. */
export async function scorerFor(repo: GameRepository, ctx: PromptContext): Promise<PromptScorer> {
  const counts = await repo.getAnswerCounts(ctx.prompt.id);
  return new PromptScorer(counts, ctx.prior);
}
