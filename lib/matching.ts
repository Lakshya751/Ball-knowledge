/**
 * Answer matching. OWNER: Backend agent. SERVER ONLY.
 *
 * Pipeline (PLAN.md §2), evaluated against ONE prompt's frozen answer set:
 *
 *   1. normalize(input)                          (lib/normalize.ts)
 *   2. exact match on a canonical name           rank 4
 *   3. exact match on an alias                   rank 3
 *   4. exact match ignoring spaces ("etoo",      rank 2
 *      "vanpersie") on any name/alias
 *   5. partial name: a trailing part of a        rank 1
 *      multi-word name ("figo", "van persie"),
 *      optionally preceded by first-name
 *      initials ("l figo", "c ronaldo")
 *   6. (caller) global lookup: the input exactly names a known football
 *      entity that is NOT in the answer set -> "not-in-answer-set"
 *   7. fuzzy: optimal-string-alignment (Damerau-Levenshtein) distance on
 *      space-less forms, with a length-aware edit budget (see maxEdits)
 *
 * At every step, if the best rank maps to more than one entity of the answer
 * set the outcome is "ambiguous" (we never guess between two valid answers,
 * because the chosen entity drives rarity scoring).
 *
 * Performance: buildPromptMatcher() precomputes hash indexes for one prompt
 * (O(total aliases of the answer set)); match() is then O(1) for steps 2–5 and
 * only scans length-compatible keys of that one prompt for fuzzy matching.
 * Build once per prompt and cache it (lib/game/context.ts does).
 */
import { normalize } from "./normalize";
import type { Alias, Entity } from "./types";

export { normalize };

/** One valid answer for a prompt, with every name it can be typed as. */
export interface AnswerCandidate {
  entity: Entity;
  aliases: Alias[];
}

export type MatchKind = "exact" | "alias" | "compact" | "partial" | "fuzzy";

export interface MatchResult {
  entity: Entity;
  kind: MatchKind;
  /** 0..1 similarity (1 for exact / alias / compact). */
  score: number;
}

export type MatchOutcome =
  | ({ status: "matched" } & MatchResult)
  /** Several answers match equally well. `entities` is SERVER ONLY (never send it to clients). */
  | { status: "ambiguous"; kind: MatchKind; entities: Entity[] }
  | { status: "no-match" };

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Partial-name keys shorter than this are not indexed ("o" from "eto o"). */
const MIN_PARTIAL_KEY_LENGTH = 3;

/** Name particles / suffixes that never stand alone as a surname key. */
const NON_SURNAME_TOKENS = new Set([
  "de", "da", "do", "das", "dos", "di", "del", "della", "van", "von", "der", "den", "le", "la",
  "el", "al", "bin", "jr", "junior", "filho", "neto", "sobrinho", "ii", "iii", "fc", "cf", "sc",
  "ac", "afc", "club", "city", "united", "real", "sporting",
]);

/**
 * Maximum Damerau-Levenshtein edits allowed for an input whose space-less
 * normalized length is `len`. Short names get no fuzzy matching at all,
 * because one edit on a 4-letter name ("kane" / "kaka") is a different player.
 *
 *   len <= 4  -> 0 (exact only)
 *   5..7      -> 1
 *   8..11     -> 2
 *   12+       -> 3
 */
export function maxEdits(len: number): number {
  if (len <= 4) return 0;
  if (len <= 7) return 1;
  if (len <= 11) return 2;
  return 3;
}

/** Shorter answer keys are never fuzzy-matched. */
const MIN_FUZZY_KEY_LENGTH = 4;

/** Inputs this long or shorter (space-less) must also share the first letter to fuzzy-match. */
const FIRST_LETTER_REQUIRED_UP_TO = 7;

// ---------------------------------------------------------------------------
// Distance
// ---------------------------------------------------------------------------

/**
 * Optimal string alignment distance (Damerau-Levenshtein with adjacent
 * transpositions, no substring re-edits) with an early exit: returns
 * `max + 1` as soon as the distance is known to exceed `max`.
 */
export function boundedDamerauLevenshtein(a: string, b: string, max: number): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prevPrev = new Array<number>(lb + 1).fill(0);
  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let v = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        v = Math.min(v, prevPrev[j - 2] + 1);
      }
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prevPrev, prev, curr] = [prev, curr, prevPrev];
  }
  return prev[lb] <= max ? prev[lb] : max + 1;
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

const RANK: Record<Exclude<MatchKind, "fuzzy">, number> = {
  exact: 4,
  alias: 3,
  compact: 2,
  partial: 1,
};

const compact = (s: string) => s.replace(/ /g, "");

/** key -> entityId -> best rank for that key. */
type KeyIndex = Map<string, Map<string, number>>;

function addKey(index: KeyIndex, key: string, entityId: string, rank: number) {
  if (!key) return;
  let byEntity = index.get(key);
  if (!byEntity) {
    byEntity = new Map();
    index.set(key, byEntity);
  }
  if ((byEntity.get(entityId) ?? 0) < rank) byEntity.set(entityId, rank);
}

/** Trailing parts of a multi-word name: "robin van persie" -> ["van persie", "persie"]. */
export function partialKeys(normalizedName: string): string[] {
  const tokens = normalizedName.split(" ").filter(Boolean);
  const keys: string[] = [];
  for (let start = 1; start < tokens.length; start++) {
    const rest = tokens.slice(start);
    if (rest.every((t) => NON_SURNAME_TOKENS.has(t))) continue;
    const key = rest.join(" ");
    if (compact(key).length < MIN_PARTIAL_KEY_LENGTH) continue;
    keys.push(key);
  }
  return keys;
}

interface FuzzyKey {
  key: string;
  entityId: string;
}

export interface PromptMatcher {
  /** Number of answers in the set. */
  readonly size: number;
  /** Full pipeline: exact-ish steps, then fuzzy. */
  match(input: string): MatchOutcome;
  /** Steps 2–5 only (no fuzzy). */
  matchExact(input: string): MatchOutcome;
  /** Step 7 only. */
  matchFuzzy(input: string): MatchOutcome;
  /** True if the entity is in this prompt's answer set. */
  has(entityId: string): boolean;
}

/**
 * Precompute lookup structures for one prompt's answer set.
 */
export function buildPromptMatcher(candidates: readonly AnswerCandidate[]): PromptMatcher {
  const entities = new Map<string, Entity>();
  const exactIndex: KeyIndex = new Map(); // full names + aliases (rank exact/alias)
  const compactIndex: KeyIndex = new Map(); // same, spaces removed
  const partialIndex: KeyIndex = new Map(); // trailing name parts
  /** Initials of each entity's names, for "l figo" style input. */
  const initials = new Map<string, Set<string>>();
  /** Fuzzy keys bucketed by space-less length. */
  const fuzzyBuckets = new Map<number, FuzzyKey[]>();
  const fuzzySeen = new Set<string>();

  const addFuzzy = (key: string, entityId: string) => {
    const c = compact(key);
    if (c.length < 3) return;
    const sig = `${c}|${entityId}`;
    if (fuzzySeen.has(sig)) return;
    fuzzySeen.add(sig);
    const bucket = fuzzyBuckets.get(c.length) ?? [];
    bucket.push({ key: c, entityId });
    fuzzyBuckets.set(c.length, bucket);
  };

  for (const { entity, aliases } of candidates) {
    entities.set(entity.id, entity);
    const names: Array<[string, number]> = [
      [entity.normalizedName || normalize(entity.canonicalName), RANK.exact],
      ...aliases.map((a): [string, number] => [a.normalizedAlias || normalize(a.alias), RANK.alias]),
    ];
    const inits = new Set<string>();
    for (const [name, rank] of names) {
      if (!name) continue;
      addKey(exactIndex, name, entity.id, rank);
      addKey(compactIndex, compact(name), entity.id, RANK.compact);
      addFuzzy(name, entity.id);
      for (const t of name.split(" ")) if (t) inits.add(t[0]);
    }
    // Partial keys come from the canonical name only: long aliases such as
    // "Ronaldo Luís Nazário de Lima" would otherwise make "lima" an answer.
    for (const key of partialKeys(names[0][0])) {
      addKey(partialIndex, key, entity.id, RANK.partial);
      addFuzzy(key, entity.id);
    }
    initials.set(entity.id, inits);
  }

  const pick = (ids: Iterable<string>, kind: MatchKind, score: number): MatchOutcome => {
    const list = [...new Set(ids)].map((id) => entities.get(id)!).filter(Boolean);
    if (list.length === 0) return { status: "no-match" };
    if (list.length === 1) return { status: "matched", entity: list[0], kind, score };
    list.sort((a, b) => b.popularity - a.popularity || a.id.localeCompare(b.id));
    return { status: "ambiguous", kind, entities: list };
  };

  /** Best-ranked entities for a key in an index. */
  const bestOf = (byEntity: Map<string, number>): { rank: number; ids: string[] } => {
    let rank = 0;
    let ids: string[] = [];
    for (const [id, r] of byEntity) {
      if (r > rank) {
        rank = r;
        ids = [id];
      } else if (r === rank) ids.push(id);
    }
    return { rank, ids };
  };

  const kindForRank = (rank: number): MatchKind =>
    rank === RANK.exact ? "exact" : rank === RANK.alias ? "alias" : rank === RANK.compact ? "compact" : "partial";

  function matchExactish(q: string): MatchOutcome {
    // 2/3. canonical name or alias
    const exact = exactIndex.get(q);
    if (exact) {
      const { rank, ids } = bestOf(exact);
      return pick(ids, kindForRank(rank), 1);
    }
    // 4. ignoring spaces
    const comp = compactIndex.get(compact(q));
    if (comp && compact(q).length >= 4) return pick(comp.keys(), "compact", 1);
    // 5. trailing part of a name ("figo", "van persie")
    const partial = partialIndex.get(q);
    if (partial) return pick(partial.keys(), "partial", 1);
    // 5b. initials + trailing part ("l figo", "c ronaldo", "r v persie" is not supported)
    const tokens = q.split(" ");
    let lead = 0;
    while (lead < tokens.length - 1 && tokens[lead].length === 1) lead++;
    if (lead > 0) {
      const rest = tokens.slice(lead).join(" ");
      const leadInitials = tokens.slice(0, lead);
      const pool = exactIndex.get(rest) ?? partialIndex.get(rest);
      if (pool) {
        const ids = [...pool.keys()].filter((id) => {
          const inits = initials.get(id);
          return !!inits && leadInitials.every((i) => inits.has(i));
        });
        if (ids.length > 0) return pick(ids, "partial", 1);
      }
    }
    return { status: "no-match" };
  }

  function matchFuzzy(q: string): MatchOutcome {
    const c = compact(q);
    const budget = maxEdits(c.length);
    if (budget === 0) return { status: "no-match" };
    let best = budget + 1;
    let bestIds: string[] = [];
    for (let len = c.length - budget; len <= c.length + budget; len++) {
      const bucket = fuzzyBuckets.get(len);
      if (!bucket) continue;
      for (const { key, entityId } of bucket) {
        if (c.length <= FIRST_LETTER_REQUIRED_UP_TO && key[0] !== c[0]) continue;
        // Keys of 3 letters or fewer are exact-only, whatever the input length.
        const allowed = key.length >= MIN_FUZZY_KEY_LENGTH ? budget : 0;
        if (allowed === 0) continue;
        const d = boundedDamerauLevenshtein(c, key, Math.min(best, allowed));
        if (d > allowed) continue;
        if (d < best) {
          best = d;
          bestIds = [entityId];
        } else if (d === best) bestIds.push(entityId);
      }
    }
    if (bestIds.length === 0) return { status: "no-match" };
    const score = 1 - best / Math.max(c.length, 1);
    return pick(bestIds, "fuzzy", Math.round(score * 1000) / 1000);
  }

  const NO_MATCH: MatchOutcome = { status: "no-match" };
  return {
    size: entities.size,
    has: (id) => entities.has(id),
    matchExact: (input) => {
      const q = normalize(input);
      return q ? matchExactish(q) : NO_MATCH;
    },
    matchFuzzy: (input) => {
      const q = normalize(input);
      return q ? matchFuzzy(q) : NO_MATCH;
    },
    match(input: string): MatchOutcome {
      const q = normalize(input);
      if (!q) return NO_MATCH;
      const ex = matchExactish(q);
      if (ex.status !== "no-match") return ex;
      return matchFuzzy(q);
    },
  };
}

/**
 * Convenience one-shot matcher (builds the index each call; prefer
 * buildPromptMatcher for repeated use). Returns null when nothing matches
 * or the input is ambiguous.
 */
export function matchAnswer(
  input: string,
  candidates: readonly AnswerCandidate[],
): MatchResult | null {
  const outcome = buildPromptMatcher(candidates).match(input);
  if (outcome.status !== "matched") return null;
  return { entity: outcome.entity, kind: outcome.kind, score: outcome.score };
}
