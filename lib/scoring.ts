/**
 * Rarity scoring. OWNER: Backend agent. SERVER ONLY.
 *
 * v3 formula: five tiers, fixed points per tier.
 *   share  = count(answer) / total_answers_for_prompt
 *
 *   tier (display name)        share               points
 *   tap-in     (Tap-in)        > 20%               10
 *   header     (Header)        10% – 20%           40
 *   worldie    (Screamer)      5% – <10%           65
 *   hidden-gem (Top Bin)       1% – <5%            85
 *   ball-knowledge             < 1%                100
 *
 * (v1 used 100*(1-share)^2, v2 a continuous log scale. Internal tier ids are
 * kept for DB compatibility.)
 *
 * Cold start (blend with the popularity prior):
 *   priorShare = prior / priorTotal            (prior = (popularity * priorWeight)^1.5)
 *   alpha      = min(1, total / T)             (T = PRIOR_BLEND_THRESHOLD = 200)
 *   share      = alpha * (count / total) + (1 - alpha) * priorShare
 *
 * Equivalently share = (count + max(0, T - total) * priorShare) / max(T, total):
 * the prior acts as (T - total) pseudo-answers spread by popularity, which
 * fade out linearly and vanish exactly at T real answers. The blend is
 * continuous in `total` (no jump at the threshold) and equals the prior when
 * nobody has answered yet.
 */
import { PRIOR_BLEND_THRESHOLD, TIER_POINTS, type Tier } from "./types";

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** Points for a share in [0, 1]: the fixed points of its tier (10/40/65/85/100). */
export function pointsForShare(share: number): number {
  return TIER_POINTS[tierForShare(share)];
}

/** Rarity tier for a share in [0, 1]. */
export function tierForShare(share: number): Tier {
  const s = clamp01(share);
  if (s > 0.2) return "tap-in";
  if (s >= 0.1) return "header";
  if (s >= 0.05) return "worldie";
  if (s >= 0.01) return "hidden-gem";
  return "ball-knowledge";
}

/**
 * Cumulative-rank bands (v4 scoring). Answers are sorted most common first;
 * `rank` is the midpoint of an answer's slice of all expected answers:
 *   ≤ 50%  tap-in          the answers half of all players give
 *   ≤ 75%  header
 *   ≤ 88%  worldie   (Screamer)
 *   ≤ 97%  hidden-gem (Top Bin)
 *   >  97% ball-knowledge  the last ~3% of answers
 */
export const RANK_BANDS: ReadonlyArray<[number, Tier]> = [
  [0.5, "tap-in"],
  [0.75, "header"],
  [0.88, "worldie"],
  [0.97, "hidden-gem"],
];

export function tierForRank(rank: number): Tier {
  for (const [limit, tier] of RANK_BANDS) if (rank <= limit) return tier;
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
 * mass grows faster than fame (exponent 1.5). Exponent 1 gave even the most
 * famous player in a 23-man squad only ~11% share (Kroos scored 79); exponent 2
 * over-concentrated it (Mbappé 43%, and well-known squad players like Kimpembe
 * fell to Ball Knowledge).
 */
export const PRIOR_SHARPNESS = 1.5;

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

  private shareOf(entityId: string, extraFor: string | null, extra: number): number {
    const own = entityId === extraFor ? extra : 0;
    return blendedShare({
      count: this.countOf(entityId) + own,
      total: this.total + (extraFor ? extra : 0),
      prior: this.prior.masses.get(entityId) ?? 0,
      priorTotal: this.prior.total,
      threshold: this.threshold,
    });
  }

  private cachedRanks?: Map<string, number>;

  /** Midpoint cumulative share of every answer, most common first (see tierForRank). */
  private ranks(extraFor: string | null, extra: number): Map<string, number> {
    if (!extraFor && this.cachedRanks) return this.cachedRanks;
    const ids = new Set<string>([...this.prior.masses.keys(), ...this.counts.keys()]);
    if (extraFor) ids.add(extraFor);
    const rows = [...ids].map((id) => ({ id, share: this.shareOf(id, extraFor, extra) }));
    rows.sort((a, b) => b.share - a.share || a.id.localeCompare(b.id));
    const sum = rows.reduce((s, r) => s + r.share, 0) || 1;
    const out = new Map<string, number>();
    let cum = 0;
    for (const r of rows) {
      const s = r.share / sum;
      out.set(r.id, cum + s / 2);
      cum += s;
    }
    if (!extraFor) this.cachedRanks = out;
    return out;
  }

  /**
   * Score for an entity. `extra` adds hypothetical answers for that entity
   * (e.g. 1 = "including the answer being submitted right now").
   *
   * The tier comes from the answer's RANK within the prompt (tierForRank), not
   * its raw share, so famous answers are always low-scoring whether a prompt
   * has 8 answers or 88.
   */
  score(entityId: string, extra = 0): Score {
    const share = this.shareOf(entityId, extra ? entityId : null, extra);
    const rank = this.ranks(extra ? entityId : null, extra).get(entityId) ?? 1;
    const tier = tierForRank(rank);
    return { share, points: TIER_POINTS[tier], tier };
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
