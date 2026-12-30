import { PROMPTS_PER_DAY, PROMPT_TIME_LIMIT_SECONDS, TIERS } from "@/lib/types";
import { TIER_BLURB } from "@/lib/client/tiers";
import { TierBadge } from "./TierBadge";

/** Compact how-to-play: the clock, rarity scoring and the four tiers. */
export function HowToPlay() {
  return (
    <section aria-labelledby="how-to-play" className="bk-card p-5">
      <h2 id="how-to-play" className="bk-display mb-3 text-2xl">
        How to play
      </h2>
      <ol className="mb-4 space-y-2 text-[0.975rem] leading-snug">
        <li className="flex gap-3">
          <span aria-hidden="true">⏱️</span>
          <span>
            <strong>{PROMPTS_PER_DAY} prompts, {PROMPT_TIME_LIMIT_SECONDS} seconds each.</strong> Type any
            valid answer. Wrong guesses only cost you time.
          </span>
        </li>
        <li className="flex gap-3">
          <span aria-hidden="true">💎</span>
          <span>
            <strong>Rarer is better.</strong> The fewer players who give your answer, the more it
            scores (up to 100).
          </span>
        </li>
        <li className="flex gap-3">
          <span aria-hidden="true">🔁</span>
          <span>
            <strong>Same prompts for everyone</strong>, new ones every day at midnight UTC.
          </span>
        </li>
      </ol>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Rarity tiers">
        {TIERS.map((t) => (
          <li key={t} className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
            <TierBadge tier={t} />
            <span className="text-sm" style={{ color: "var(--bk-ink-soft)" }}>
              {TIER_BLURB[t]}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
