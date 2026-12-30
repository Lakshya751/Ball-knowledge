"use client";

import Link from "next/link";
import { startTransition, useEffect, useState } from "react";
import type { IsoDate, PlayResult } from "@/lib/types";
import { formatIsoDate, todayUtc } from "@/lib/client/date";
import { loadResult } from "@/lib/client/storage";

/**
 * Today's date + call to action. The date and "already played" flag are read
 * after mount (they depend on the clock and localStorage), so the prerendered
 * shell stays deterministic.
 */
export function HomeHero() {
  const [today, setToday] = useState<IsoDate | null>(null);
  const [played, setPlayed] = useState<PlayResult | null>(null);

  useEffect(() => {
    startTransition(() => {
      const date = todayUtc();
      setToday(date);
      setPlayed(loadResult(date));
    });
  }, []);

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <p className="text-sm font-semibold uppercase tracking-widest opacity-80" aria-live="polite">
        {today ? (
          <time dateTime={today}>{formatIsoDate(today)}</time>
        ) : (
          <span>Today&apos;s daily</span>
        )}
      </p>
      {played ? (
        <>
          <p className="text-lg">
            You scored <strong className="bk-display text-2xl">{played.totalScore}</strong> today.
          </p>
          <Link href="/results" className="bk-btn bk-btn-primary w-full max-w-xs">
            See today&apos;s results
          </Link>
          <p className="text-sm opacity-80">New prompts at midnight UTC.</p>
        </>
      ) : (
        <Link href="/play" className="bk-btn bk-btn-primary w-full max-w-xs">
          Play today&apos;s 7 <span aria-hidden="true">→</span>
        </Link>
      )}
    </div>
  );
}
