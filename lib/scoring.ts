/**
 * Rarity scoring. OWNER: Backend agent.
 *
 * v1 formula (PLAN.md §1):
 *   share  = count(answer) / total_answers_for_prompt
 *   points = round(100 * (1 - share) ^ 2)
 *   tier   = share > 20% Tap-in | 5–20% Worldie | 1–5% Hidden Gem | < 1% Ball Knowledge
 * Cold start: below PRIOR_BLEND_THRESHOLD answers, blend real counts with a
 * popularity prior (entity.popularity * priorWeight).
 */
import type { Tier } from "./types";

/** TODO(backend): points (0..100) for a share in [0, 1]. */
export function pointsForShare(share: number): number {
  void share;
  throw new Error("TODO(backend): pointsForShare not implemented");
}

/** TODO(backend): rarity tier for a share in [0, 1]. */
export function tierForShare(share: number): Tier {
  void share;
  throw new Error("TODO(backend): tierForShare not implemented");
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
}

/** TODO(backend): blended share = real share mixed with prior share until ~PRIOR_BLEND_THRESHOLD answers. */
export function blendedShare(input: BlendInput): number {
  void input;
  throw new Error("TODO(backend): blendedShare not implemented");
}
