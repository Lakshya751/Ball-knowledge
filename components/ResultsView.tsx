"use client";

import Link from "next/link";
import { startTransition, useEffect, useState } from "react";
import type { DailyResultsResponse, IsoDate, PlayResult } from "@/lib/types";
import { getGameApi } from "@/lib/client/api";
import { todayUtc } from "@/lib/client/date";
import { landingFor } from "@/lib/client/pitch";
import { loadResult, saveResult } from "@/lib/client/storage";
import { MatchReport } from "./results/MatchReport";
import { ShotMap } from "./results/ShotMap";
import { ShareButton } from "./ShareButton";
import { DevReplayButton } from "./DevReplayButton";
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
        <div className="bk-board h-72 animate-pulse" />
        <div className="bk-card h-96" />
      </div>
    );
  }

  if (state.status === "none") {
    return (
      <div className="bk-card bk-rise mt-8 flex flex-col items-center gap-4 p-6 text-center">
        <h1 className="bk-display text-4xl">No match yet</h1>
        <p>You haven&apos;t finished today&apos;s 7 on this device.</p>
        <Link href="/play" className="bk-btn bk-btn-primary bk-btn-big">
          Kick off <span aria-hidden="true">⚽</span>
        </Link>
      </div>
    );
  }

  const { result, stats } = state;
  const rows = [...result.results].sort((a, b) => a.position - b.position);

  return (
    <div className="flex flex-col gap-5">
      <MatchReport result={result} />
      <ShareButton result={result} />
      <div className="flex justify-center">
        <DevReplayButton />
      </div>

      {!result.final ? (
        <p className="bk-card p-4 text-sm leading-snug">
          <strong>Provisional scores.</strong> Rarity is recalculated at the end of the day (midnight UTC)
          once everyone has played, so points, tiers and kick distances may still change.
        </p>
      ) : null}

      <ShotMap results={rows} />

      <section aria-labelledby="breakdown" className="flex flex-col gap-3">
        <h2 id="breakdown" className="bk-display bk-outline text-3xl">
          Your kicks
        </h2>
        <ol className="flex flex-col gap-3">
          {rows.map((r, i) => {
            const top = stats?.find((p) => p.promptId === r.promptId)?.topAnswers ?? [];
            const distance = r.correct ? landingFor(r.points, r.tier, r.promptId).distance : null;
            return (
              <li key={r.promptId} className="bk-card bk-rise p-4" style={{ animationDelay: `${i * 50}ms` }}>
                <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                  <span
                    className="bk-display mr-1 inline-grid h-6 w-6 place-items-center rounded-full text-xs"
                    style={{ background: "var(--kit-1)", color: "var(--kit-ink)" }}
                  >
                    {r.position}
                  </span>{" "}
                  {r.text}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="bk-display text-xl">
                    {r.correct ? r.canonicalName : <span className="opacity-60">No goal</span>}
                  </p>
                  <div className="flex items-center gap-2">
                    <TierBadge tier={r.correct ? r.tier : null} />
                    <span className="bk-num w-10 text-right text-xl">{r.points}</span>
                  </div>
                </div>
                {r.correct && r.share !== null ? (
                  <p className="mt-1 text-xs" style={{ color: "var(--ink-soft)" }}>
                    {formatShare(r.share)} of players said this · kick travelled {distance}m
                  </p>
                ) : null}
                {top.length > 0 ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-bold">Most common answers</summary>
                    <ul className="mt-2 flex flex-col gap-1">
                      {top.map((t) => (
                        <li key={t.canonicalName} className="flex justify-between gap-2">
                          <span>{t.canonicalName}</span>
                          <span className="bk-num opacity-80">{formatShare(t.share)}</span>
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

      <p className="text-center">
        <span className="bk-chip text-sm">
          New prompts at midnight UTC ·{" "}
          <Link href="/" className="underline underline-offset-4">
            Home
          </Link>
        </span>
      </p>
    </div>
  );
}

function formatShare(share: number): string {
  const pct = share * 100;
  return pct < 1 ? "<1%" : `${Math.round(pct)}%`;
}
