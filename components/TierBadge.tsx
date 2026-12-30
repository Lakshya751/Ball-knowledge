import { TIER_LABELS, type Tier } from "@/lib/types";
import { TIER_EMOJI } from "@/lib/client/tiers";

/** Coloured pill for a rarity tier (or a miss when tier is null). */
export function TierBadge({ tier, className = "" }: { tier: Tier | null; className?: string }) {
  return (
    <span className={`bk-tier ${className}`} data-tier={tier ?? "miss"}>
      <span aria-hidden="true">{tier ? TIER_EMOJI[tier] : "✕"}</span>
      {tier ? TIER_LABELS[tier] : "Miss"}
    </span>
  );
}
