/**
 * Optional repository capabilities. OWNER: Backend agent.
 *
 * These are NOT part of the GameRepository interface (lib/repo/types.ts, owned
 * by the Architect). Implementations may provide them; the game layer
 * feature-detects each one and falls back to the base interface otherwise.
 * Proposed for promotion into GameRepository (see the PR description).
 */
import type { GameRepository } from "../repo/types";
import type { IsoDate, Play, Tier } from "../types";

export interface FinalScore {
  promptId: string;
  entityId: string;
  points: number;
  tier: Tier;
}

export interface RepositoryCapabilities {
  /**
   * Ids of ALL entities (not just one prompt's answers) whose canonical name or
   * alias normalizes exactly to `normalized`. Lets the API tell "a real
   * football name, but wrong" from "unrecognized", and stops fuzzy matching
   * from turning a different real player into a valid answer.
   */
  findEntityIdsByName?(normalized: string): Promise<string[]>;
  /** The play for (deviceId, date) without creating it. */
  findPlay?(deviceId: string, date: IsoDate): Promise<Play | null>;
  /** Refresh derived counters / materialized views (end-of-day job). */
  refreshAnswerCounts?(): Promise<void>;
  /**
   * Bulk end-of-day finalization: write final points/tier for every correct
   * submission of `date` matching (promptId, entityId), recompute every play's
   * total, and close unfinished plays at `finishedAt`. Returns plays touched.
   */
  finalizeDay?(date: IsoDate, scores: FinalScore[], finishedAt: string): Promise<number>;
}

export type ExtendedRepository = GameRepository & RepositoryCapabilities;

export const extended = (repo: GameRepository) => repo as ExtendedRepository;
