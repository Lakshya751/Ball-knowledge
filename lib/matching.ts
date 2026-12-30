/**
 * Answer matching. OWNER: Backend agent.
 *
 * Pipeline (PLAN.md §2): normalize -> exact alias match within the prompt's
 * answer set -> fuzzy fallback (trigram / Levenshtein with threshold) ->
 * disambiguate (prefer most popular valid entity) -> log rejects.
 */
import { normalize } from "./normalize";
import type { Alias, Entity } from "./types";

export { normalize };

/** One valid answer for a prompt, with every name it can be typed as. */
export interface AnswerCandidate {
  entity: Entity;
  aliases: Alias[];
}

export type MatchKind = "exact" | "fuzzy";

export interface MatchResult {
  entity: Entity;
  kind: MatchKind;
  /** 0..1 similarity (1 for exact). */
  score: number;
}

/**
 * Match raw player input against a prompt's answer set.
 * Returns null when nothing matches well enough.
 *
 * TODO(backend): implement exact + fuzzy matching and ambiguity handling.
 */
export function matchAnswer(
  input: string,
  candidates: readonly AnswerCandidate[],
): MatchResult | null {
  void input;
  void candidates;
  throw new Error("TODO(backend): matchAnswer not implemented");
}
