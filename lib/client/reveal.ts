/**
 * Pure helpers for the answer reveal ("team sheet") on the results screen:
 * tier counts for the filter chips, search + filter, pagination and caching.
 */
import { TIERS, type IsoDate, type RevealAnswer, type RevealResponse, type Tier } from "@/lib/types";
import type { GameApi } from "./api";
import { normalizeName } from "./normalize";

/** Chip order: rarest first. */
export const REVEAL_TIER_ORDER: readonly Tier[] = [...TIERS].reverse();

/** Rows shown per page ("Show 50 more"). */
export const REVEAL_PAGE_SIZE = 50;

export type TierCounts = Record<Tier, number> & { all: number };

/** Number of answers per tier, plus `all`. */
export function tierCounts(answers: readonly RevealAnswer[]): TierCounts {
  const counts = { all: answers.length } as TierCounts;
  for (const t of TIERS) counts[t] = 0;
  for (const a of answers) counts[a.tier] += 1;
  return counts;
}

/** True if every word of the query appears in the (accent-insensitive) name. */
export function matchesQuery(name: string, query: string): boolean {
  const q = normalizeName(query);
  if (!q) return true;
  const n = normalizeName(name);
  return q.split(" ").every((word) => n.includes(word));
}

export interface RevealFilter {
  /** Tier chip, or null for "All". */
  tier: Tier | null;
  query: string;
}

/** Answers matching the tier chip and search box, keeping the server's order (rarest first). */
export function filterAnswers(answers: readonly RevealAnswer[], filter: RevealFilter): RevealAnswer[] {
  return answers.filter((a) => (filter.tier === null || a.tier === filter.tier) && matchesQuery(a.canonicalName, filter.query));
}

/** The player's own answer, if they scored. */
export function yourAnswer(reveal: RevealResponse): RevealAnswer | null {
  return reveal.yourEntityId ? (reveal.answers.find((a) => a.entityId === reveal.yourEntityId) ?? null) : null;
}

/** How many OTHER players gave the same answer (the count includes you). */
export function othersWhoChose(answer: RevealAnswer): number {
  return Math.max(0, answer.count - 1);
}

/**
 * Below this many real correct answers on a prompt, shares come mostly from the
 * popularity estimate, so we don't show "x% of players".
 */
export const REAL_SHARE_MIN_ANSWERS = 30;

/** True once a prompt has enough real answers for honest percentages. */
export function hasRealShares(totalAnswers: number | null | undefined): boolean {
  return (totalAnswers ?? 0) >= REAL_SHARE_MIN_ANSWERS;
}

/** "31% of players" when real, otherwise null (callers show "Early estimate"). */
export function shareLabel(share: number | null, totalAnswers: number | null | undefined): string | null {
  if (share === null || !hasRealShares(totalAnswers)) return null;
  return `${formatPercent(share)} of players`;
}

/** "12%" / "<1%" / "0%" label for a share 0..1. */
export function formatPercent(share: number): string {
  if (share <= 0) return "0%";
  const pct = share * 100;
  return pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}

/**
 * Per-prompt cache of reveal requests (successful ones only), so reopening a
 * panel is instant and two panels never fetch the same prompt twice.
 */
export function createRevealCache(api: Pick<GameApi, "reveal">) {
  const cache = new Map<string, Promise<RevealResponse>>();
  return {
    get(date: IsoDate, promptId: string): Promise<RevealResponse> {
      const key = `${date}|${promptId}`;
      let p = cache.get(key);
      if (!p) {
        p = api.reveal(date, promptId);
        cache.set(key, p);
        // Don't cache failures (e.g. 403 before finishing, network errors).
        p.catch(() => cache.delete(key));
      }
      return p;
    },
    clear() {
      cache.clear();
    },
  };
}
