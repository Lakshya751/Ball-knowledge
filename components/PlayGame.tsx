"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { DailyResponse, Tier } from "@/lib/types";
import { ApiRequestError, getGameApi } from "@/lib/client/api";
import { clearProgress, loadProgress, saveProgress, saveResult } from "@/lib/client/storage";
import { TierBadge } from "./TierBadge";
import { TimerBar } from "./TimerBar";
import { useCountdown } from "./useCountdown";

type Feedback =
  | { kind: "correct"; name: string; tier: Tier | null; points: number }
  | { kind: "wrong"; input: string }
  | { kind: "used"; input: string }
  | { kind: "timeup" }
  | null;

type Outcome = "pending" | "hit" | "miss";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string; retry: boolean }
  | { status: "ready"; daily: DailyResponse };

/** How long feedback stays up before moving to the next prompt. */
const ADVANCE_AFTER_CORRECT_MS = 1700;
const ADVANCE_AFTER_TIMEUP_MS = 1300;

export function PlayGame() {
  const router = useRouter();
  const api = getGameApi();

  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [points, setPoints] = useState<number[]>([]);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [locked, setLocked] = useState(true);
  const [pending, setPending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [frozenMs, setFrozenMs] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [mock, setMock] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const shakeRef = useRef<HTMLDivElement>(null);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [attempt, setAttempt] = useState(0);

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
          setLoad({ status: "error", message: "There's no daily scheduled for today. Check back soon!", retry: false });
        } else {
          setLoad({ status: "error", message: "Couldn't load today's prompts.", retry: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, router, attempt]);

  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
  }, []);

  // --- Finish ---------------------------------------------------------------
  const finish = useCallback(async () => {
    if (!daily) return;
    setFinishing(true);
    setLocked(true);
    setDeadline(null);
    try {
      const result = await api.finish({ playId: daily.playId });
      saveResult(result);
      clearProgress(daily.date);
      router.push("/results");
    } catch {
      setFinishing(false);
      setLoad({ status: "error", message: "Couldn't submit your play. Check your connection.", retry: true });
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
        if (next >= daily.prompts.length) {
          void finish();
        } else {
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
        setFeedback(null);
        setInput("");
        setFrozenMs(null);
        setLocked(false);
        setDeadline(performance.now() + res.msRemaining);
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

  const timeUp = useCallback(() => {
    setLocked(true);
    setDeadline(null);
    setFrozenMs(0);
    setFeedback({ kind: "timeup" });
    markOutcome(index, "miss");
    advance(ADVANCE_AFTER_TIMEUP_MS);
  }, [advance, index, markOutcome]);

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
        { transform: "translateX(-8px)" },
        { transform: "translateX(8px)" },
        { transform: "translateX(-6px)" },
        { transform: "translateX(6px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 380, easing: "ease-in-out" },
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
        setLocked(true);
        setDeadline(null);
        setFrozenMs(res.msRemaining);
        setFeedback({ kind: "correct", name: res.canonicalName ?? text, tier: res.tier, points: res.points });
        markOutcome(index, "hit", res.points);
        advance(ADVANCE_AFTER_CORRECT_MS);
      } else if (res.timedOut) {
        timeUp();
      } else {
        setDeadline(performance.now() + res.msRemaining);
        setFeedback(res.alreadyUsed ? { kind: "used", input: text } : { kind: "wrong", input: text });
        shake();
        setInput("");
      }
    } catch {
      setFeedback({ kind: "wrong", input: text });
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
    advance(0);
  }

  // --- Render ---------------------------------------------------------------
  if (load.status === "loading") {
    return <PlaySkeleton />;
  }
  if (load.status === "error") {
    return (
      <div className="bk-card bk-rise flex flex-col items-center gap-4 p-6 text-center" role="alert">
        <p className="text-lg font-semibold">{load.message}</p>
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
        <Link href="/" className="underline underline-offset-4">
          Back home
        </Link>
      </div>
    );
  }

  const total = points.reduce((s, p) => s + p, 0);
  const n = load.daily.prompts.length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <ol className="flex items-center gap-1.5" aria-label="Progress">
          {outcomes.map((o, i) => (
            <li key={i}>
              <span
                className="bk-dot block"
                data-state={i === index && !finishing ? "current" : o === "hit" ? "done" : o === "miss" ? "miss" : "todo"}
              />
              <span className="bk-sr-only">
                Prompt {i + 1}: {i === index ? "current" : o === "hit" ? "correct" : o === "miss" ? "missed" : "to play"}
              </span>
            </li>
          ))}
        </ol>
        <p className="text-sm font-semibold" aria-live="off">
          <span className="bk-display text-xl tabular-nums">{total}</span> pts
        </p>
      </div>

      {prompt ? (
        <section
          key={prompt.id}
          className="bk-pitch bk-rise px-6 pt-6 pb-7"
          aria-labelledby="prompt-text"
          aria-describedby="prompt-pos"
        >
          <div className="relative z-10 flex flex-col gap-4">
            <p id="prompt-pos" className="bk-display text-lg opacity-90">
              Prompt {prompt.position}
              <span className="opacity-70"> / {n}</span>
            </p>
            <h1 id="prompt-text" className="text-[1.6rem] leading-tight font-bold sm:text-3xl">
              {prompt.text}
            </h1>
          </div>
        </section>
      ) : null}

      <TimerBar msLeft={msLeft} totalMs={totalMs} />

      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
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
            placeholder={locked ? "" : "Type an answer…"}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={locked || finishing}
            aria-invalid={feedback?.kind === "wrong" || feedback?.kind === "used"}
            aria-describedby="feedback"
            maxLength={80}
          />
        </div>
        <div className="flex gap-3">
          <button
            type="submit"
            className="bk-btn bk-btn-primary flex-1"
            disabled={locked || pending || finishing || input.trim() === ""}
          >
            {pending ? "Checking…" : "Shoot"}
          </button>
          <button type="button" className="bk-btn bk-btn-ghost" onClick={skip} disabled={locked || finishing}>
            Skip
          </button>
        </div>
      </form>

      <div id="feedback" aria-live="polite" className="min-h-[7.5rem]">
        <FeedbackPanel feedback={feedback} finishing={finishing} />
      </div>

      {mock ? (
        <p className="text-center text-xs opacity-70">
          Practice mode: sample prompts (the live API isn&apos;t available yet).
        </p>
      ) : null}
    </div>
  );
}

function FeedbackPanel({ feedback, finishing }: { feedback: Feedback; finishing: boolean }) {
  if (finishing) {
    return <p className="bk-rise text-center text-lg font-semibold">Full time! Tallying your score…</p>;
  }
  if (!feedback) return null;
  switch (feedback.kind) {
    case "correct":
      return (
        <div className="bk-card relative flex flex-col items-center gap-2 overflow-hidden p-4 text-center">
          <span className="bk-burst" aria-hidden="true" />
          <p className="bk-display bk-pop text-3xl">
            <span aria-hidden="true">⚽ </span>
            {feedback.name}
          </p>
          <div className="bk-pop flex items-center gap-2" style={{ animationDelay: "120ms" }}>
            <TierBadge tier={feedback.tier} />
            <span className="bk-display text-2xl">+{feedback.points}</span>
          </div>
          <p className="text-xs opacity-75">Provisional points</p>
        </div>
      );
    case "wrong":
      return (
        <p className="bk-rise text-center font-semibold" style={{ color: "var(--bk-danger)" }}>
          “{feedback.input}” isn&apos;t a valid answer. Keep going!
          <span className="mt-1 block text-sm font-normal opacity-80">Tip: try a full name if it&apos;s ambiguous.</span>
        </p>
      );
    case "used":
      return (
        <p className="bk-rise text-center font-semibold">
          You&apos;ve already tried “{feedback.input}”. Try something else.
        </p>
      );
    case "timeup":
      return (
        <p className="bk-display bk-pop text-center text-3xl" style={{ color: "var(--bk-danger)" }}>
          Time&apos;s up!
        </p>
      );
  }
}

function PlaySkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading today's prompts">
      <div className="h-4 w-40 rounded-full opacity-20" style={{ background: "currentColor" }} />
      <div className="bk-pitch h-44 animate-pulse" />
      <div className="bk-timer-track" />
      <div className="bk-input opacity-50" />
    </div>
  );
}
