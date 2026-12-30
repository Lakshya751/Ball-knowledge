import type { Tier } from "@/lib/types";

/** Pitch emoji per tier, used on badges and in the match-report share line. */
export const TIER_EMOJI: Record<Tier, string> = {
  "tap-in": "👟",
  header: "💫",
  worldie: "🚀",
  "hidden-gem": "🎯",
  "ball-knowledge": "🥅",
};

/** A kick that didn't score. */
export const MISS_EMOJI = "❌";

/** Short explanation used in How to Play. */
export const TIER_BLURB: Record<Tier, string> = {
  "tap-in": "Lots of people said it. Lands just outside your box. 10 pts.",
  header: "Fewer than 1 in 5. Nodded into midfield. 40 pts.",
  worldie: "Fewer than 1 in 10. Flies past halfway. 65 pts.",
  "hidden-gem": "Fewer than 1 in 20. Edge of their box. 85 pts.",
  "ball-knowledge": "Fewer than 1 in 100. Top corner! 100 pts.",
};
