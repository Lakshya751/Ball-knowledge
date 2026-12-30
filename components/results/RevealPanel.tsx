"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { TIER_LABELS, type IsoDate, type PromptResult, type RevealResponse, type Tier } from "@/lib/types";
import { ApiRequestError } from "@/lib/client/api";
import {
  REVEAL_PAGE_SIZE,
  REVEAL_TIER_ORDER,
  filterAnswers,
  formatPercent,
  hasRealShares,
  othersWhoChose,
  tierCounts,
  yourAnswer,
  type createRevealCache,
} from "@/lib/client/reveal";
import { TIER_EMOJI } from "@/lib/client/tiers";
import { TierBadge } from "../TierBadge";

type RevealCache = ReturnType<typeof createRevealCache>;

type Load =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "locked" }
  | { status: "error"; message: string }
  | { status: "ready"; data: RevealResponse };

/**
 * "Team sheet" of every accepted answer for one prompt, opened from a kick card.
 * Fetched lazily on first open and cached per prompt.
 */
export function RevealPanel({ date, row, cache }: { date: IsoDate; row: PromptResult; cache: RevealCache }) {
  const panelId = useId();
  const searchId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const [tier, setTier] = useState<Tier | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(REVEAL_PAGE_SIZE);

  function fetchReveal() {
    setLoad({ status: "loading" });
    cache.get(date, row.promptId).then(
      (data) => setLoad({ status: "ready", data }),
      (err: unknown) => {
        if (err instanceof ApiRequestError && err.code === "not_revealed") setLoad({ status: "locked" });
        else if (err instanceof ApiRequestError && err.code === "not_implemented")
          setLoad({ status: "error", message: "The full answer list isn't available yet. Check back soon!" });
        else setLoad({ status: "error", message: "Couldn't load the answers. Check your connection." });
      },
    );
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && (load.status === "idle" || load.status === "error")) fetchReveal();
  }

  // Move focus into the panel when it opens.
  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open]);

  const data = load.status === "ready" ? load.data : null;
  const counts = useMemo(() => (data ? tierCounts(data.answers) : null), [data]);
  const filtered = useMemo(() => (data ? filterAnswers(data.answers, { tier, query }) : []), [data, tier, query]);
  const mine = data ? yourAnswer(data) : null;
  const maxShare = data ? Math.max(0.0001, ...data.answers.map((a) => a.share)) : 1;
  const visible = filtered.slice(0, shown);
  const real = data ? hasRealShares(data.totalAnswers) : false;

  const buttonLabel = data ? `See all ${data.answers.length} answers` : "See every answer";

  return (
    <div className="mt-3">
      <button
        type="button"
        className="bk-btn bk-btn-ghost w-full text-base"
        style={{ minHeight: 44, padding: "0.4rem 1rem" }}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
      >
        <span aria-hidden="true">📋</span> {open ? "Hide answers" : buttonLabel}
        <span aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 150ms" }}>
          ▾
        </span>
      </button>

      {open ? (
        <section id={panelId} className="bk-sheet bk-rise mt-3" aria-labelledby={`${panelId}-title`}>
          <header className="bk-sheet-head">
            <p className="text-[0.65rem] font-black tracking-[0.22em] uppercase">
              Team sheet · Prompt {row.position}
            </p>
            <h3 id={`${panelId}-title`} ref={headingRef} tabIndex={-1} className="bk-display text-xl outline-none">
              Every accepted answer
            </h3>
            {data ? (
              <p className="text-xs font-bold opacity-90">
                {data.answers.length} answers · {data.totalAnswers.toLocaleString("en-GB")} correct answers given
                {data.final ? "" : " · provisional"}
              </p>
            ) : null}
            {data && !real ? (
              <p className="text-xs font-bold opacity-90">
                Early estimate: tiers come from how well-known each answer is until enough people have played.
              </p>
            ) : null}
          </header>

          <div className="flex flex-col gap-3 p-3">
            {load.status === "loading" || load.status === "idle" ? (
              <p className="py-6 text-center font-bold" role="status">
                <span className="bk-bob inline-block" aria-hidden="true">
                  ⚽
                </span>{" "}
                Fetching the team sheet…
              </p>
            ) : null}

            {load.status === "locked" ? (
              <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
                <p className="text-3xl" aria-hidden="true">
                  🔒
                </p>
                <p className="bk-display text-xl">Finish today&apos;s 7 to unlock every answer</p>
                <Link href="/play" className="bk-btn bk-btn-primary">
                  Kick off <span aria-hidden="true">⚽</span>
                </Link>
              </div>
            ) : null}

            {load.status === "error" ? (
              <div className="flex flex-col items-center gap-3 py-4 text-center" role="alert">
                <p className="font-bold">{load.message}</p>
                <button type="button" className="bk-btn bk-btn-primary" onClick={fetchReveal}>
                  Try again
                </button>
              </div>
            ) : null}

            {data && counts ? (
              <>
                {/* Your pick, pinned */}
                <div className="bk-sheet-mine" data-tier={mine?.tier ?? "miss"}>
                  <p className="text-[0.65rem] font-black tracking-[0.2em] uppercase opacity-80">Your pick</p>
                  {mine ? (
                    <>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="bk-display text-xl">{mine.canonicalName}</span>
                        <TierBadge tier={mine.tier} />
                        <span className="bk-display text-lg">+{mine.points}</span>
                      </div>
                      <p className="mt-1 text-sm font-semibold">
                        {othersWhoChose(mine) === 0
                          ? "Nobody else chose this. Pure ball knowledge!"
                          : `${othersWhoChose(mine).toLocaleString("en-GB")} other player${othersWhoChose(mine) === 1 ? "" : "s"} chose this`}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 font-bold">You didn&apos;t score on this one. Here&apos;s what you could have had:</p>
                  )}
                </div>

                {/* Tier chips */}
                <div role="group" aria-label="Filter by tier" className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className="bk-filter"
                    data-tier="all"
                    aria-pressed={tier === null}
                    onClick={() => {
                      setTier(null);
                      setShown(REVEAL_PAGE_SIZE);
                    }}
                  >
                    All <span className="bk-num">{counts.all}</span>
                  </button>
                  {REVEAL_TIER_ORDER.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className="bk-filter"
                      data-tier={t}
                      aria-pressed={tier === t}
                      disabled={counts[t] === 0}
                      onClick={() => {
                        setTier(tier === t ? null : t);
                        setShown(REVEAL_PAGE_SIZE);
                      }}
                    >
                      <span aria-hidden="true">{TIER_EMOJI[t]}</span> {TIER_LABELS[t]} <span className="bk-num">{counts[t]}</span>
                    </button>
                  ))}
                </div>

                {/* Search */}
                <div>
                  <label htmlFor={searchId} className="mb-1 block text-xs font-black tracking-widest uppercase">
                    Search answers
                  </label>
                  <input
                    id={searchId}
                    type="search"
                    className="bk-input"
                    style={{ minHeight: 46, fontSize: "1.05rem", padding: "0.5rem 0.8rem" }}
                    placeholder="e.g. Figo, Mbappe…"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setShown(REVEAL_PAGE_SIZE);
                    }}
                  />
                </div>

                <p className="text-xs font-bold" style={{ color: "var(--ink-soft)" }} role="status" aria-live="polite">
                  Showing {Math.min(shown, filtered.length)} of {filtered.length}
                  {filtered.length !== data.answers.length ? ` (${data.answers.length} in total)` : ""}
                </p>

                {filtered.length === 0 ? (
                  <p className="py-4 text-center font-bold">No answers match. Try another spelling.</p>
                ) : (
                  <ol className="bk-sheet-list" aria-label={`Answers for prompt ${row.position}`}>
                    {visible.map((a, i) => {
                      const isMine = mine?.entityId === a.entityId;
                      return (
                        <li key={a.entityId} className="bk-sheet-row" data-mine={isMine || undefined}>
                          <span className="bk-sheet-num" aria-hidden="true">
                            {i + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-bold">{a.canonicalName}</span>
                              {isMine ? <span className="bk-sheet-you">You</span> : null}
                            </div>
                            {a.count === 0 ? (
                              <p className="text-xs font-bold italic" style={{ color: "var(--sheet-gold)" }}>
                                Nobody&apos;s found this one yet ⭐
                              </p>
                            ) : !real ? (
                              <p className="text-xs" style={{ color: "var(--ink-soft)" }}>
                                Found by {a.count.toLocaleString("en-GB")} player{a.count === 1 ? "" : "s"} · early
                                estimate
                              </p>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span className="bk-sheet-bar" aria-hidden="true">
                                  <span
                                    data-tier={a.tier}
                                    style={{ transform: `scaleX(${Math.max(0.03, a.share / maxShare)})` }}
                                  />
                                </span>
                                <span className="text-xs whitespace-nowrap" style={{ color: "var(--ink-soft)" }}>
                                  {formatPercent(a.share)} of players
                                </span>
                              </div>
                            )}
                          </div>
                          <span className="bk-sheet-tier" data-tier={a.tier} title={TIER_LABELS[a.tier]}>
                            <span aria-hidden="true">{TIER_EMOJI[a.tier]}</span>
                            <span className="bk-sr-only">{TIER_LABELS[a.tier]}</span>
                          </span>
                          <span className="bk-num w-9 text-right text-lg">
                            {a.points}
                            <span className="bk-sr-only"> points</span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {filtered.length > shown ? (
                  <button type="button" className="bk-btn bk-btn-ghost self-center text-base" onClick={() => setShown((n) => n + REVEAL_PAGE_SIZE)}>
                    Show {Math.min(REVEAL_PAGE_SIZE, filtered.length - shown)} more
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
