/**
 * Pure play-screen logic (kept out of the component so it is unit-testable):
 * resuming from server progress, what to do with the input after an answer,
 * and the two-tap skip confirmation.
 */
import type { AnswerResponse, DailyResponse, Tier } from "@/lib/types";
import { landingFor, markerFor } from "./pitch";
import type { LocalProgress } from "./storage";

export type Outcome = "pending" | "hit" | "miss";

export interface ResumeMarker {
  n: number;
  x: number;
  y: number;
  tier: Tier;
}

export interface ResumeState {
  /** Prompt to play next (0-based); equals prompts.length when nothing is left. */
  index: number;
  outcomes: Outcome[];
  points: number[];
  markers: ResumeMarker[];
  /** Attempts already used per prompt (seeds commentary variety). */
  attempts: number[];
  /** True when every prompt is scored or missed: just finish. */
  done: boolean;
}

/**
 * Where to pick up after a (re)load. Uses the server's `progress` when present:
 * scored prompts count as hits with their points and markers and are NEVER
 * replayed; missed ones (or ones skipped locally) are misses; play continues at
 * the first prompt that is unstarted or still active. Without `progress`
 * (older server) falls back to the locally saved index.
 */
export function resumeFrom(daily: DailyResponse, local: LocalProgress | null): ResumeState {
  const n = daily.prompts.length;
  const mine = local && local.playId === daily.playId ? local : null;
  const skipped = new Set(mine?.skipped ?? []);

  if (!daily.progress) {
    const start = mine ? Math.min(mine.index, n) : 0;
    return {
      index: start,
      outcomes: daily.prompts.map((_, i) => (i < start ? "miss" : "pending")),
      points: daily.prompts.map(() => 0),
      markers: [],
      attempts: daily.prompts.map(() => 0),
      done: start >= n,
    };
  }

  const outcomes: Outcome[] = [];
  const points: number[] = [];
  const markers: ResumeMarker[] = [];
  const attempts: number[] = [];
  let bk = 0;
  daily.prompts.forEach((prompt) => {
    const p = daily.progress!.find((x) => x.promptId === prompt.id);
    attempts.push(p?.attempts ?? 0);
    if (p?.status === "scored") {
      const landing = landingFor(p.points, p.tier, prompt.id);
      const spot = markerFor(landing, landing.tier === "ball-knowledge" ? bk++ : 0);
      outcomes.push("hit");
      points.push(p.points);
      markers.push({ n: prompt.position, x: spot.x, y: spot.y, tier: landing.tier });
    } else if (p?.status === "missed" || skipped.has(prompt.id)) {
      outcomes.push("miss");
      points.push(0);
    } else {
      outcomes.push("pending");
      points.push(0);
    }
  });
  const next = outcomes.indexOf("pending");
  return { index: next === -1 ? n : next, outcomes, points, markers, attempts, done: next === -1 };
}

/**
 * What the answer box shows after a response. Wrong, ambiguous and repeated
 * guesses KEEP the text and select it, so a typo can be fixed or simply typed
 * over. Correct and timed-out answers lock the prompt.
 */
export function inputAfterAnswer(res: AnswerResponse, typed: string): { value: string; select: boolean } {
  if (res.correct) return { value: typed, select: false };
  if (res.timedOut) return { value: "", select: false };
  return { value: typed, select: true };
}

/** How long an armed Skip waits for the confirming second tap. */
export const SKIP_CONFIRM_MS = 3000;

/**
 * Two-tap skip: the first tap arms it ("Tap again to skip"), a second tap within
 * SKIP_CONFIRM_MS skips. An expired arm counts as a fresh first tap.
 */
export function skipTap(armedAt: number | null, now: number): { action: "arm" | "skip"; armedAt: number | null } {
  if (armedAt !== null && now - armedAt < SKIP_CONFIRM_MS) return { action: "skip", armedAt: null };
  return { action: "arm", armedAt: now };
}
