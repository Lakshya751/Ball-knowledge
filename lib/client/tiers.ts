import type { Tier } from "@/lib/types";

/** Share-card square per tier (most common -> rarest), plus a miss. */
export const TIER_EMOJI: Record<Tier, string> = {
  "tap-in": "🟩",
  worldie: "🟦",
  "hidden-gem": "🟪",
  "ball-knowledge": "🟨",
};

export const MISS_EMOJI = "⬛";

/** Short explanation used in How to Play and results. */
export const TIER_BLURB: Record<Tier, string> = {
  "tap-in": "Over 20% gave it",
  worldie: "5–20% gave it",
  "hidden-gem": "1–5% gave it",
  "ball-knowledge": "Under 1% — elite",
};
