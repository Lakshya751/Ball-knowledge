"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { TIER_LABELS, type AnswerResponse, type DailyResponse, type Tier } from "@/lib/types";
import { ApiRequestError, getGameApi } from "@/lib/client/api";
import { commentaryFor, type CommentaryOutcome } from "@/lib/client/commentary";
import { landingFor, markerFor } from "@/lib/client/pitch";
import { clearProgress, loadProgress, saveProgress, saveResult } from "@/lib/client/storage";
import { CommentaryBanner } from "./play/CommentaryBanner";
import { KickStage, type KickHandle, type KickMarker } from "./play/KickStage";
import { Whistle } from "./play/Whistle";
import { TierBadge } from "./TierBadge";
import { TimerBar } from "./TimerBar";
import { useCountdown } from "./useCountdown";

type Feedback =
  | { kind: "correct"; name: string; tier: Tier; points: number; distance: number; caption: string }
  | { kind: "wrong"; input: string; caption: string; message: string }
  | { kind: "timeup"; caption: string }
  | null;

type Outcome = "pending" | "hit" | "miss";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string; retry: boolean }
  | { status: "ready"; daily: DailyResponse };

/** How long the result stays up before the next prompt. */
const ADVANCE_AFTER_CORRECT_MS = 2000;
const ADVANCE_AFTER_TOP_BINS_MS = 2800;
const ADVANCE_AFTER_TIMEUP_MS = 1800;

function rejectFeedback(res: AnswerResponse, input: string): { outcome: CommentaryOutcome; message: string; kick: "scuff" | "flag" | "hop" } {
  if (res.alreadyUsed) return { outcome: "already-used", message: `You've already tried “${input}”.`, kick: "hop" };
  switch (res.reason) {
    case "ambiguous":
      return { outcome: "ambiguous", message: `“${input}” could be a few people. Try a fuller name.`, kick: "hop" };
    case "not-in-answer-set":
      return { outcome: "wrong", message: `“${input}” is a real name, but not a right answer here.`, kick: "flag" };
    default:
      return { outcome: "wrong", message: `“${input}” isn't a valid answer.`, kick: "scuff" };
  }
}

export function PlayGame() {
  const router = useRouter();
  const api = getGameApi();

  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [points, setPoints] = useState<number[]>([]);
  const [markers, setMarkers] = useState<KickMarker[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [frozenMs, setFrozenMs] = useState<number | null>(null);
  const [locked, setLocked] = useState(true);
  const [pending, setPending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [announce, setAnnounce] = useState("");
  const [whistle, setWhistle] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [mock, setMock] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const shakeRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<KickHandle | null>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tries = useRef(0);

  const daily = load.status === "ready" ? load.daily : null;
  const prompt = daily?.prompts[index] ?? null;
  const totalMs = (prompt?.timeLimitSeconds ?? 20) * 1000;

  // --- Load today's daily -------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    api
      .daily()
      .then((d) => {
        if (cancelled) return;
        setMock(api.isMock());
        if (d.finished) {
          router.replace("/results");
          return;
        }
        const saved = loadProgress(d.date);
        const start = saved && saved.playId === d.playId ? Math.min(saved.index, d.prompts.length - 1) : 0;
        setOutcomes(d.prompts.map((_, i) => (i < start ? "miss" : "pending")));
        setPoints(d.prompts.map(() => 0));
        setIndex(start);
        setLoad({ status: "ready", daily: d });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiRequestError && err.code === "no_daily") {
          setLoad({ status: "error", message: "No match scheduled today. Check back soon!", retry: false });
        } else {
          setLoad({ status: "error", message: "Couldn't load today's prompts.", retry: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, router, attempt]);

  useEffect(
    () => () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
    },
    [],
  );

  // --- Finish ---------------------------------------------------------------
  const finish = useCallback(async () => {
    if (!daily) return;
    setFinishing(true);
    setLocked(true);
    setDeadline(null);
    setWhistle("Full time!");
    setAnnounce("Full time! Tallying your score.");
    try {
      const result = await api.finish({ playId: daily.playId });
      saveResult(result);
      clearProgress(daily.date);
      router.push("/results");
    } catch {
      setFinishing(false);
      setWhistle(null);
      setLoad({ status: "error", message: "Couldn't submit your match. Check your connection.", retry: true });
    }
  }, [api, daily, router]);

  const advance = useCallback(
    (delayMs: number) => {
      if (!daily) return;
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
      advanceTimer.current = setTimeout(() => {
        advanceTimer.current = null;
        const next = index + 1;
        setDeadline(null);
        setFrozenMs(null);
        setFeedback(null);
        setWhistle(null);
        if (next >= daily.prompts.length) {
          void finish();
        } else {
          stageRef.current?.reset();
          saveProgress(daily.date, { playId: daily.playId, index: next });
          setIndex(next);
        }
      }, delayMs);
    },
    [daily, finish, index],
  );

  // --- Start the server clock for each prompt ------------------------------
  useEffect(() => {
    if (!daily || !prompt) return;
    let cancelled = false;
    saveProgress(daily.date, { playId: daily.playId, index });
    api
      .start({ playId: daily.playId, promptId: prompt.id })
      .then((res) => {
        if (cancelled) return;
        tries.current = 0;
        setFeedback(null);
        setInput("");
        setFrozenMs(null);
        setLocked(false);
        setDeadline(performance.now() + res.msRemaining);
        setAnnounce(`Prompt ${prompt.position} of ${daily.prompts.length}: ${prompt.text}`);
        requestAnimationFrame(() => inputRef.current?.focus());
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiRequestError && err.code === "already_finished") {
          router.replace("/results");
        } else {
          setLoad({ status: "error", message: "Couldn't start the clock for this prompt.", retry: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, daily, prompt, index, router]);

  const markOutcome = useCallback((i: number, o: Outcome, pts = 0) => {
    setOutcomes((prev) => prev.map((v, j) => (j === i ? o : v)));
    setPoints((prev) => prev.map((v, j) => (j === i ? pts : v)));
  }, []);

  const seedFor = useCallback(
    () => ({ date: daily?.date ?? "", position: prompt?.position ?? index + 1, attempt: tries.current }),
    [daily, prompt, index],
  );

  const timeUp = useCallback(() => {
    setLocked(true);
    setDeadline(null);
    setFrozenMs(0);
    const caption = commentaryFor("time-up", seedFor());
    setFeedback({ kind: "timeup", caption });
    setWhistle("Time's up!");
    setAnnounce(`Time's up! ${caption}`);
    markOutcome(index, "miss");
    advance(ADVANCE_AFTER_TIMEUP_MS);
  }, [advance, index, markOutcome, seedFor]);

  const onExpire = useCallback(() => {
    if (!locked) timeUp();
  }, [locked, timeUp]);

  const countdown = useCountdown(deadline, onExpire);
  const msLeft = frozenMs ?? countdown;

  function shake() {
    const el = shakeRef.current;
    if (!el || typeof el.animate !== "function") return;
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    } catch {
      // ignore
    }
    el.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-10px) rotate(-1deg)" },
        { transform: "translateX(10px) rotate(1deg)" },
        { transform: "translateX(-7px)" },
        { transform: "translateX(7px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 400, easing: "ease-in-out" },
    );
  }

  // --- Answer ---------------------------------------------------------------
  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!daily || !prompt || locked || pending || !text) return;
    setPending(true);
    try {
      const res = await api.answer({ playId: daily.playId, promptId: prompt.id, input: text });
      if (res.correct) {
        const i = index;
        const tier = landingFor(res.points, res.tier, prompt.id).tier;
        const landing = landingFor(res.points, tier, prompt.id);
        const name = res.canonicalName ?? text;
        const caption = commentaryFor(tier, seedFor());
        setLocked(true);
        setDeadline(null);
        setFrozenMs(res.msRemaining);
        setFeedback(null);
        markOutcome(i, "hit", res.points);
        setAnnounce(
          `Correct! ${name}. ${TIER_LABELS[tier]}, ${res.points} points, ${landing.distance} metres. ${caption}`,
        );
        await stageRef.current?.kick({ points: res.points, tier, seed: prompt.id });
        setMarkers((m) => {
          const rest = m.filter((x) => x.n !== prompt.position);
          const spot = markerFor(landing, rest.filter((x) => x.tier === "ball-knowledge").length);
          return [...rest, { n: prompt.position, x: spot.x, y: spot.y, tier }];
        });
        setFeedback({ kind: "correct", name, tier, points: res.points, distance: landing.distance, caption });
        advance(tier === "ball-knowledge" ? ADVANCE_AFTER_TOP_BINS_MS : ADVANCE_AFTER_CORRECT_MS);
      } else if (res.timedOut) {
        timeUp();
      } else {
        const r = rejectFeedback(res, text);
        const caption = commentaryFor(r.outcome, seedFor());
        tries.current += 1;
        setDeadline(performance.now() + res.msRemaining);
        setFeedback({ kind: "wrong", input: text, caption, message: r.message });
        setAnnounce(`${r.message} ${caption}`);
        shake();
        setInput("");
        void stageRef.current?.miss(r.kick, `${prompt.id}|${tries.current}`);
      }
    } catch (err) {
      const message =
        err instanceof ApiRequestError && err.code === "rate_limited"
          ? "Whoa, slow down! Too many shots at this one."
          : "That shot didn't reach the ref. Check your connection and try again.";
      setFeedback({ kind: "wrong", input: text, caption: "Technical problems in the commentary box…", message });
      setAnnounce(message);
    } finally {
      setPending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  function skip() {
    if (!daily || locked) return;
    setLocked(true);
    setDeadline(null);
    markOutcome(index, "miss");
    setAnnounce("Skipped.");
    advance(0);
  }

  // --- Render ---------------------------------------------------------------
  if (load.status === "loading") {
    return <PlaySkeleton />;
  }
  if (load.status === "error") {
    return (
      <div className="bk-card bk-rise mt-10 flex flex-col items-center gap-4 p-6 text-center" role="alert">
        <p className="text-lg font-bold">{load.message}</p>
        {load.retry ? (
          <button
            type="button"
            className="bk-btn bk-btn-primary"
            onClick={() => {
              setLoad({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        ) : null}
        <Link href="/" className="font-semibold underline underline-offset-4">
          Back home
        </Link>
      </div>
    );
  }

  const total = points.reduce((s, p) => s + p, 0);
  const n = load.daily.prompts.length;

  return (
    <>
      <KickStage handleRef={stageRef} readoutRef={readoutRef} markers={markers} />
      <p className="bk-sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
      {whistle ? <Whistle label={whistle} /> : null}

      <div className="pointer-events-none relative z-10 flex min-h-[calc(100dvh-5rem)] flex-col gap-3">
        {/* Top: progress, score and prompt */}
        <div className="pointer-events-auto flex items-center justify-between gap-3">
          <ol className="bk-chip gap-1.5" aria-label="Progress">
            {outcomes.map((o, i) => (
              <li key={i}>
                <span
                  className="bk-dot block"
                  data-state={i === index && !finishing ? "current" : o === "hit" ? "done" : o === "miss" ? "miss" : "todo"}
                />
                <span className="bk-sr-only">
                  Prompt {i + 1}: {i === index ? "current" : o === "hit" ? "scored" : o === "miss" ? "missed" : "to play"}
                </span>
              </li>
            ))}
          </ol>
          <p className="bk-board flex items-center gap-2 px-3 py-1">
            <span className="text-xs font-black tracking-widest uppercase bk-kit-accent">Pts</span>
            <span className="bk-digit text-xl">{String(total).padStart(3, "0")}</span>
          </p>
        </div>

        {prompt ? (
          <section key={prompt.id} className="bk-card bk-rise pointer-events-auto p-4" aria-labelledby="prompt-text">
            <p className="bk-display text-sm tracking-wide uppercase" style={{ color: "var(--ink-soft)" }}>
              Prompt {prompt.position} <span aria-hidden="true">/</span>
              <span className="bk-sr-only"> of </span> {n}
            </p>
            <h1 id="prompt-text" className="bk-display mt-1 mb-3 text-[1.55rem] leading-tight sm:text-3xl">
              {prompt.text}
            </h1>
            <TimerBar msLeft={msLeft} totalMs={totalMs} />
          </section>
        ) : null}

        <div className="flex-1" />

        {/* Distance readout (updated by the stage while the ball travels) */}
        <div className="bk-readout flex justify-end" aria-hidden="true">
          <span className="bk-board px-3 py-1">
            <span ref={readoutRef} className="bk-num text-2xl" style={{ color: "var(--led)" }} />
          </span>
        </div>

        <div className="min-h-[5.5rem]">
          <ResultBanner feedback={feedback} />
        </div>

        <form onSubmit={submit} className="pointer-events-auto flex flex-col gap-2" noValidate>
          <label htmlFor="answer" className="bk-sr-only">
            Your answer
          </label>
          <div ref={shakeRef}>
            <input
              ref={inputRef}
              id="answer"
              name="bk-answer"
              className="bk-input"
              type="text"
              inputMode="text"
              enterKeyHint="go"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="words"
              spellCheck={false}
              placeholder={locked ? "" : "Type your answer…"}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={locked || finishing}
              aria-invalid={feedback?.kind === "wrong"}
              maxLength={100}
            />
          </div>
          <div className="flex gap-3">
            <button
              type="submit"
              className="bk-btn bk-btn-primary flex-1"
              disabled={locked || pending || finishing || input.trim() === ""}
            >
              {pending ? "Checking…" : "Shoot!"} <span aria-hidden="true">⚽</span>
            </button>
            <button type="button" className="bk-btn bk-btn-ghost" onClick={skip} disabled={locked || finishing}>
              Skip
            </button>
          </div>
          {mock ? (
            <p className="bk-chip self-center text-xs">Practice mode: sample prompts (live API unavailable)</p>
          ) : null}
        </form>
      </div>
    </>
  );
}

function ResultBanner({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  if (feedback.kind === "correct") {
    return (
      <CommentaryBanner key={`c-${feedback.name}`} caption={feedback.caption}>
        <div className="flex flex-wrap items-center gap-2">
          <TierBadge tier={feedback.tier} className="bk-pop" />
          <span className="bk-display bk-pop text-xl" style={{ animationDelay: "80ms" }}>
            +{feedback.points}
          </span>
          <span className="bk-num text-sm" style={{ color: "#4a5a66" }}>
            {feedback.distance}m
          </span>
        </div>
        <p className="bk-display truncate text-2xl">{feedback.name}</p>
      </CommentaryBanner>
    );
  }
  if (feedback.kind === "timeup") {
    return <CommentaryBanner key="timeup" caption={feedback.caption} />;
  }
  return (
    <CommentaryBanner key={`w-${feedback.input}-${feedback.caption}`} caption={feedback.caption}>
      <p className="text-sm font-bold" style={{ color: "#c8102e" }}>
        {feedback.message}
      </p>
    </CommentaryBanner>
  );
}

function PlaySkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading today's prompts">
      <div className="bk-chip h-8 w-44 opacity-70" />
      <div className="bk-card h-40 animate-pulse" />
      <div className="flex-1" />
      <div className="bk-input opacity-60" />
    </div>
  );
}
