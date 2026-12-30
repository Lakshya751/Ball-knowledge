import { PROMPTS_PER_DAY, PROMPT_TIME_LIMIT_SECONDS, TIERS } from "@/lib/types";
import { TIER_BLURB } from "@/lib/client/tiers";
import { PitchSvg } from "./pitch/PitchSvg";
import { TierBadge } from "./TierBadge";

/** Compact how-to-play: the clock, rarity = distance, the lock-in rule, and the five zones on a mini pitch. */
export function HowToPlay() {
  return (
    <section aria-labelledby="how-to-play" className="bk-card p-5">
      <h2 id="how-to-play" className="bk-display mb-3 text-3xl">
        How to play
      </h2>
      <ul className="mb-4 space-y-2 text-[0.975rem] leading-snug">
        <li className="flex gap-3">
          <span aria-hidden="true">⏱️</span>
          <span>
            <strong>
              {PROMPTS_PER_DAY} prompts, {PROMPT_TIME_LIMIT_SECONDS} seconds each.
            </strong>{" "}
            Wrong guesses only cost time.
          </span>
        </li>
        <li className="flex gap-3">
          <span aria-hidden="true">🔒</span>
          <span>
            <strong>Your first right answer locks in.</strong> One goal per prompt, so don&apos;t settle
            for the obvious one: go for a rare answer first.
          </span>
        </li>
        <li className="flex gap-3">
          <span aria-hidden="true">🦶</span>
          <span>
            <strong>Rarer answers fly further.</strong> The fewer people who say it, the more points
            (up to 100) and the further down the pitch your kick goes.
          </span>
        </li>
      </ul>
      <div className="flex items-stretch gap-4">
        <div className="bk-stripes w-[112px] shrink-0 self-center overflow-hidden rounded-xl border-[3px] border-[var(--card-line)]">
          <PitchSvg zones className="block h-auto w-full" title="Mini pitch: the five scoring zones" />
        </div>
        <ol className="flex flex-col justify-between gap-2" aria-label="Scoring zones, furthest first">
          {[...TIERS].reverse().map((t) => (
            <li key={t} className="flex flex-col items-start gap-0.5">
              <TierBadge tier={t} />
              <span className="text-[0.82rem] leading-tight" style={{ color: "var(--ink-soft)" }}>
                {TIER_BLURB[t]}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
