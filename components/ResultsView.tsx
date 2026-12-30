"use client";

import Link from "next/link";
import { startTransition, useEffect, useState } from "react";
import type { DailyResultsResponse, IsoDate, PlayResult } from "@/lib/types";
import { getGameApi } from "@/lib/client/api";
import { formatIsoDate, todayUtc } from "@/lib/client/date";
import { emojiGrid } from "@/lib/client/share";
import { loadResult, saveResult } from "@/lib/client/storage";
import { ShareButton } from "./ShareButton";
import { TierBadge } from "./TierBadge";

type State =
  | { status: "loading" }
  | { status: "none"; date: IsoDate }
  | { status: "ready"; result: PlayResult; stats: DailyResultsResponse["prompts"] | null };

export function ResultsView() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const date = todayUtc();
    const local = loadResult(date);
    if (local) startTransition(() => setState({ status: "ready", result: local, stats: null }));

    getGameApi()
      .results(date)
      .then((res) => {
        if (cancelled) return;
        const play = res.play ?? local;
        if (!play) {
          setState({ status: "none", date });
          return;
        }
        if (res.play) saveResult(res.play);
        setState({ status: "ready", result: play, stats: res.prompts });
      })
      .catch(() => {
        if (cancelled) return;
        if (!local) setState({ status: "none", date });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading results">
        <div className="bk-pitch h-48 animate-pulse" />
        <div className="bk-card h-64" />
      </div>
    );
  }

  if (state.status === "none") {
    return (
      <div className="bk-card bk-rise flex flex-col items-center gap-4 p-6 text-center">
        <h1 className="bk-display text-3xl">No result yet</h1>
        <p>You haven&apos;t finished today&apos;s daily on this device.</p>
        <Link href="/play" className="bk-btn bk-btn-primary">
          Play today&apos;s 7
        </Link>
      </div>
    );
  }

  const { result, stats } = state;
  const correct = result.results.filter((r) => r.correct).length;
  const rows = [...result.results].sort((a, b) => a.position - b.position);

  return (
    <div className="flex flex-col gap-6">
      <section className="bk-pitch bk-rise px-6 pt-8 pb-7 text-center" aria-labelledby="results-title">
        <div className="relative z-10 flex flex-col items-center gap-2">
          <p className="text-sm font-semibold uppercase tracking-widest opacity-90">
            <time dateTime={result.date}>{formatIsoDate(result.date)}</time>
          </p>
          <h1 id="results-title" className="bk-display text-2xl">
            Full time
          </h1>
          <p className="bk-display bk-pop text-7xl tabular-nums" style={{ color: "var(--bk-accent)" }}>
            {result.totalScore}
            <span className="bk-sr-only"> points</span>
          </p>
          <p className="font-semibold">
            {correct}/{rows.length} answered
          </p>
          <p className="mt-1 text-3xl tracking-[0.15em]" role="img" aria-label="Tier grid for your seven answers">
            {emojiGrid(rows)}
          </p>
        </div>
      </section>

      <ShareButton result={result} />

      {!result.final ? (
        <p className="bk-card p-4 text-sm leading-snug">
          <strong>Scores are provisional.</strong> Rarity is recalculated at the end of the day (midnight
          UTC) once everyone has played, so your points and tiers may still change.
        </p>
      ) : null}

      <section aria-labelledby="breakdown" className="flex flex-col gap-3">
        <h2 id="breakdown" className="bk-display text-2xl">
          Your answers
        </h2>
        <ol className="flex flex-col gap-3">
          {rows.map((r, i) => {
            const top = stats?.find((p) => p.promptId === r.promptId)?.topAnswers ?? [];
            return (
              <li key={r.promptId} className="bk-card bk-rise p-4" style={{ animationDelay: `${i * 50}ms` }}>
                <p className="text-sm" style={{ color: "var(--bk-ink-soft)" }}>
                  <span className="bk-display mr-1">{r.position}.</span> {r.text}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-lg font-bold">
                    {r.correct ? r.canonicalName : <span className="opacity-60">No answer</span>}
                  </p>
                  <div className="flex items-center gap-2">
                    <TierBadge tier={r.correct ? r.tier : null} />
                    <span className="bk-display w-12 text-right text-xl tabular-nums">{r.points}</span>
                  </div>
                </div>
                {r.correct && r.share !== null ? (
                  <p className="mt-1 text-xs" style={{ color: "var(--bk-ink-soft)" }}>
                    {formatShare(r.share)} of players gave this answer
                  </p>
                ) : null}
                {top.length > 0 ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-semibold">Most common answers</summary>
                    <ul className="mt-2 flex flex-col gap-1">
                      {top.map((t) => (
                        <li key={t.canonicalName} className="flex justify-between gap-2">
                          <span>{t.canonicalName}</span>
                          <span className="tabular-nums opacity-80">{formatShare(t.share)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>

      <p className="text-center text-sm opacity-80">
        New prompts at midnight UTC. <Link href="/" className="underline underline-offset-4">Home</Link>
      </p>
    </div>
  );
}

function formatShare(share: number): string {
  const pct = share * 100;
  return pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}
