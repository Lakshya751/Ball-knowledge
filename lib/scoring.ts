/**
 * Rarity scoring. OWNER: Backend agent. SERVER ONLY.
 *
 * v2 formula:
 *   share  = count(answer) / total_answers_for_prompt
 *   points = clamp(round(100 * (-log10(share) - 0.5) / 2), 5, 100)
 *   (v1 used 100 * (1 - share)^2, which gave even the most common answer
 *   ~80 points on prompts with many answers.)
 *   tier   = share > 20% Tap-in | 5–20% Worldie | 1–5% Hidden Gem | < 1% Ball Knowledge
 *
 * Tier boundaries (inclusive side noted):
 *   share >  0.20          -> tap-in
 *   0.05 <= share <= 0.20  -> worldie
 *   0.01 <= share <  0.05  -> hidden-gem
 *   share <  0.01          -> ball-knowledge
 *
 * Cold start (blend with the popularity prior):
 *   priorShare = prior / priorTotal            (prior = (popularity * priorWeight)^2)
 *   alpha      = min(1, total / T)             (T = PRIOR_BLEND_THRESHOLD = 200)
 *   share      = alpha * (count / total) + (1 - alpha) * priorShare
 *
 * Equivalently share = (count + max(0, T - total) * priorShare) / max(T, total):
 * the prior acts as (T - total) pseudo-answers spread by popularity, which
 * fade out linearly and vanish exactly at T real answers. The blend is
 * continuous in `total` (no jump at the threshold) and equals the prior when
 * nobody has answered yet.
 */
import { PRIOR_BLEND_THRESHOLD, type Tier } from "./types";

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** Minimum points for any correct answer, however common. */
export const MIN_POINTS = 5;

/**
 * Points (MIN_POINTS..100) for a share in [0, 1], on a log scale so that
 * popular answers score low and the scale spreads out across rare ones:
 *   points = 100 * (-log10(share) - 0.5) / 2, clamped to [MIN_POINTS, 100]
 * Anchors: 31.6% → 0 (floored to 5), 20% → 10, 5% → 40, 1% → 75, ≤0.32% → 100.
 * The tier boundaries line up with point bands: tap-in ≲10, worldie 10–40,
 * hidden-gem 40–75, ball-knowledge 75–100.
 */
export function pointsForShare(share: number): number {
  const s = clamp01(share);
  if (s <= 0) return 100;
  const raw = (100 * (-Math.log10(s) - 0.5)) / 2;
  return Math.round(Math.min(100, Math.max(MIN_POINTS, raw)));
}

/** Rarity tier for a share in [0, 1]. */
export function tierForShare(share: number): Tier {
  const s = clamp01(share);
  if (s > 0.2) return "tap-in";
  if (s >= 0.05) return "worldie";
  if (s >= 0.01) return "hidden-gem";
  return "ball-knowledge";
}

export interface BlendInput {
  /** Correct answers for this entity on this prompt. */
  count: number;
  /** All correct answers for this prompt. */
  total: number;
  /** This entity's prior mass (e.g. popularity * priorWeight). */
  prior: number;
  /** Sum of prior mass over the prompt's whole answer set. */
  priorTotal: number;
  /** Override PRIOR_BLEND_THRESHOLD (tests / tuning). */
  threshold?: number;
}

/** Blended share = real share mixed with the prior share until PRIOR_BLEND_THRESHOLD answers. */
export function blendedShare(input: BlendInput): number {
  const threshold = input.threshold ?? PRIOR_BLEND_THRESHOLD;
  const total = Math.max(0, input.total);
  const count = Math.min(Math.max(0, input.count), total);
  const priorShare = input.priorTotal > 0 ? clamp01(input.prior / input.priorTotal) : 0;
  if (threshold <= 0 || total >= threshold) return total > 0 ? count / total : priorShare;
  const alpha = total / threshold;
  const realShare = total > 0 ? count / total : 0;
  return clamp01(alpha * realShare + (1 - alpha) * priorShare);
}

export interface Score {
  share: number;
  points: number;
  tier: Tier;
}

export function scoreForShare(share: number): Score {
  const s = clamp01(share);
  return { share: s, points: pointsForShare(s), tier: tierForShare(s) };
}

/**
 * How strongly the prior concentrates on famous answers. Real answer
 * distributions are heavily skewed (most people type the same few stars), so
 * mass grows with the square of fame rather than linearly. With exponent 1, a
 * 23-player squad gave even the most famous player only ~11% share.
 */
export const PRIOR_SHARPNESS = 2;

/**
 * Prior mass per answer: (popularity * priorWeight) ^ PRIOR_SHARPNESS. If the whole answer set has
 * zero popularity (no data yet), fall back to priorWeight alone, and if that is
 * zero too, to a uniform prior, so priorTotal is always > 0 for a non-empty set.
 */
export function priorMasses(
  answers: ReadonlyArray<{ entityId: string; priorWeight: number }>,
  popularityOf: (entityId: string) => number,
): { masses: Map<string, number>; total: number } {
  const build = (f: (a: { entityId: string; priorWeight: number }) => number) => {
    const masses = new Map<string, number>();
    let total = 0;
    for (const a of answers) {
      const m = Math.max(0, f(a));
      masses.set(a.entityId, m);
      total += m;
    }
    return { masses, total };
  };
  const finite = (x: number) => (Number.isFinite(x) ? x : 0);
  let r = build((a) =>
    (Math.max(0, finite(popularityOf(a.entityId))) * Math.max(0, finite(a.priorWeight))) ** PRIOR_SHARPNESS,
  );
  if (r.total <= 0) r = build((a) => finite(a.priorWeight));
  if (r.total <= 0) r = build(() => 1);
  return r;
}

/**
 * Score every entity of one prompt from its answer counts (live or final).
 * Used for provisional scores, results pages and the end-of-day recompute.
 */
export class PromptScorer {
  readonly total: number;
  private counts: Map<string, number>;

  constructor(
    counts: ReadonlyArray<{ entityId: string; count: number }>,
    private prior: { masses: Map<string, number>; total: number },
    private threshold: number = PRIOR_BLEND_THRESHOLD,
  ) {
    this.counts = new Map(counts.map((c) => [c.entityId, c.count]));
    this.total = counts.reduce((sum, c) => sum + c.count, 0);
  }

  countOf(entityId: string): number {
    return this.counts.get(entityId) ?? 0;
  }

  /**
   * Score for an entity. `extra` adds hypothetical answers for that entity
   * (e.g. 1 = "including the answer being submitted right now").
   */
  score(entityId: string, extra = 0): Score {
    const share = blendedShare({
      count: this.countOf(entityId) + extra,
      total: this.total + extra,
      prior: this.prior.masses.get(entityId) ?? 0,
      priorTotal: this.prior.total,
      threshold: this.threshold,
    });
    return scoreForShare(share);
  }

  /** Entities with at least one answer, most common first. */
  top(limit: number): Array<{ entityId: string; count: number } & Score> {
    return [...this.counts]
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([entityId, count]) => ({ entityId, count, ...this.score(entityId) }));
  }
}
