"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, type MouseEvent } from "react";
import type { IsoDate, PlayResult } from "@/lib/types";
import { formatIsoDate, todayUtc } from "@/lib/client/date";
import { KICK_SPOT } from "@/lib/client/pitch";
import { loadResult } from "@/lib/client/storage";
import { Ball } from "./pitch/Ball";
import { DevReplayButton } from "./DevReplayButton";
import { PitchSvg } from "./pitch/PitchSvg";

/** Crop of your own penalty area. */
const HERO_VIEW = { x: 6, y: 72, w: 56, h: 37 };

/**
 * Landing hero: the ball sits on your penalty spot; "Kick off" boots it up the
 * pitch and into the game. Date and "already played" are read after mount.
 */
export function HomeHero() {
  const router = useRouter();
  const ballRef = useRef<HTMLDivElement>(null);
  const [today, setToday] = useState<IsoDate | null>(null);
  const [played, setPlayed] = useState<PlayResult | null>(null);
  const [kicking, setKicking] = useState(false);

  useEffect(() => {
    startTransition(() => {
      const date = todayUtc();
      setToday(date);
      setPlayed(loadResult(date));
    });
  }, []);

  function kickOff(e: MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (kicking) return;
    setKicking(true);
    let reduced = false;
    try {
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      // ignore
    }
    const el = ballRef.current;
    if (reduced || !el || typeof el.animate !== "function") {
      router.push("/play");
      return;
    }
    try {
      navigator.vibrate?.(15);
    } catch {
      // ignore
    }
    el.animate(
      [
        { transform: "translate(-50%, -50%) scale(1, 1)" },
        { transform: "translate(-50%, -50%) scale(1.3, 0.7)", offset: 0.1 },
        { transform: "translate(-50%, -260%) scale(1.5) rotate(360deg)", offset: 0.55 },
        { transform: "translate(-50%, -700%) scale(0.6) rotate(720deg)", opacity: 0 },
      ],
      { duration: 650, easing: "cubic-bezier(0.3, 0.6, 0.4, 1)", fill: "forwards" },
    ).finished.then(
      () => router.push("/play"),
      () => router.push("/play"),
    );
  }

  const left = ((KICK_SPOT.x - HERO_VIEW.x) / HERO_VIEW.w) * 100;
  const top = ((KICK_SPOT.y - HERO_VIEW.y) / HERO_VIEW.h) * 100;

  return (
    <section className="flex flex-col items-center gap-4 text-center" aria-labelledby="title">
      <h1 id="title" className="bk-display bk-outline bk-rise mt-2 text-[3.4rem] leading-[0.9] sm:text-7xl">
        Ball
        <br />
        Knowledge
      </h1>
      <p className="bk-chip bk-rise max-w-xs text-[0.95rem] leading-snug" style={{ animationDelay: "80ms" }}>
        7 football questions a day. The rarer your right answer, the further it flies.
      </p>

      <div
        className="bk-card relative w-full overflow-hidden p-0"
        style={{ aspectRatio: `${HERO_VIEW.w} / ${HERO_VIEW.h}` }}
        aria-hidden="true"
      >
        <PitchSvg viewBox={HERO_VIEW} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" />
        <div className="bk-flood" />
        <div
          className="bk-ball-shadow absolute h-3 w-12"
          style={{ left: `${left}%`, top: `calc(${top}% + 22px)`, transform: "translate(-50%, -50%)" }}
        />
        <div ref={ballRef} className="absolute" style={{ left: `${left}%`, top: `${top}%`, transform: "translate(-50%, -50%)" }}>
          <div className={kicking ? undefined : "bk-bob"}>
            <Ball size={48} />
          </div>
        </div>
        <p className="bk-display absolute top-3 left-3 rounded-lg bg-black/70 px-2 py-1 text-xs text-white">
          {today ? <time dateTime={today}>{formatIsoDate(today)}</time> : "Today"}
        </p>
      </div>

      {played ? (
        <div className="flex w-full flex-col items-center gap-2">
          <p className="bk-chip text-base">
            You scored <span className="bk-digit text-lg">{played.totalScore}</span> today
          </p>
          <Link href="/results" className="bk-btn bk-btn-primary bk-btn-big w-full max-w-xs">
            Full-time report <span aria-hidden="true">📋</span>
          </Link>
          <p className="bk-chip text-sm">New prompts at midnight UTC</p>
          <DevReplayButton />
        </div>
      ) : (
        <Link href="/play" onClick={kickOff} className="bk-btn bk-btn-primary bk-btn-big w-full max-w-xs">
          Kick off <span aria-hidden="true">⚽</span>
        </Link>
      )}
    </section>
  );
}
