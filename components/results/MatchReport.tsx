import type { PlayResult } from "@/lib/types";
import { kickLine, rareGoals, reportCommentary } from "@/lib/client/share";

function Digits({ value, min = 1, className = "" }: { value: number; min?: number; className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      {String(value)
        .padStart(min, "0")
        .split("")
        .map((d, i) => (
          <span key={i} className="bk-digit">
            {d}
          </span>
        ))}
    </span>
  );
}

/** Stadium-scoreboard match report (the in-app version of the share text). */
export function MatchReport({ result }: { result: PlayResult }) {
  const goals = rareGoals(result.results);
  const onTarget = result.results.filter((r) => r.correct).length;
  const commentary = reportCommentary(result);

  return (
    <section className="bk-board bk-rise overflow-hidden" aria-labelledby="report-title">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 text-xs font-black tracking-[0.2em] uppercase">
        <h1 id="report-title" className="bk-kit-accent">
          Full time
        </h1>
        <time dateTime={result.date} className="text-right text-white/85">
          {result.date}
        </time>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-3">
        <p className="bk-display text-right text-sm leading-tight">
          Ball Knowledge <span className="bk-kit-accent">FC</span>
        </p>
        <p className="flex items-center gap-1 text-4xl">
          <Digits value={goals} />
          <span className="text-white/70" aria-hidden="true">
            –
          </span>
          <Digits value={0} />
          <span className="bk-sr-only">
            {goals} rare goals to nil
          </span>
        </p>
        <p className="bk-display text-sm leading-tight text-white/85">The Daily XI</p>
      </div>
      <p className="mt-1 px-3 text-center text-[0.68rem] font-bold tracking-wide text-white/75">
        Rare goals: Hidden Gems + Ball Knowledge answers
      </p>

      <div className="mt-3 flex flex-col items-center gap-1 border-t-2 border-white/10 px-4 py-3">
        <p className="text-xs font-black tracking-[0.25em] text-white/80 uppercase">Total points</p>
        <p className="bk-pop text-6xl">
          <Digits value={result.totalScore} min={3} />
          <span className="bk-sr-only">{result.totalScore} points</span>
        </p>
        <p className="text-sm font-bold text-white/90">
          {onTarget}/{result.results.length} on target
        </p>
        <p className="mt-1 text-3xl tracking-[0.12em]" role="img" aria-label="Your seven kicks by tier">
          {kickLine(result.results)}
        </p>
      </div>

      <p className="flex gap-2 border-t-2 border-white/10 px-4 py-3 text-[0.95rem] leading-snug italic">
        <span aria-hidden="true">🎙️</span>
        <span>“{commentary}”</span>
      </p>
    </section>
  );
}
