"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Scoreboard total that rolls up to its new value, with a "+N" that floats off
 * the board whenever points are added.
 */
export function ScoreTicker({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const [gain, setGain] = useState<{ n: number; key: number } | null>(null);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (value === start) return;
    let reduced = false;
    try {
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      // ignore
    }
    let raf = 0;
    if (value > start) {
      raf = requestAnimationFrame(() => setGain({ n: value - start, key: Date.now() }));
    }
    if (reduced) {
      const r = requestAnimationFrame(() => setShown(value));
      return () => {
        cancelAnimationFrame(raf);
        cancelAnimationFrame(r);
      };
    }
    const t0 = performance.now();
    const dur = 700;
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - (1 - p) ** 3;
      setShown(Math.round(start + (value - start) * eased));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return (
    <p className="bk-board relative flex items-center gap-2 px-3 py-1">
      <span className="text-xs font-black tracking-widest uppercase bk-kit-accent">Pts</span>
      <span key={gain?.key ?? 0} className={`bk-digit text-xl${gain ? " bk-bump" : ""}`} aria-label={`${value} points`}>
        {String(shown).padStart(3, "0")}
      </span>
      {gain ? (
        <span key={gain.key} className="bk-gain bk-display" aria-hidden="true" onAnimationEnd={() => setGain(null)}>
          +{gain.n}
        </span>
      ) : null}
    </p>
  );
}
