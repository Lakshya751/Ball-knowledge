"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts down to `deadline` (a performance.now() timestamp). Returns ms left,
 * or null before a deadline is known. Calls `onExpire` once when it hits zero.
 * The deadline itself comes from the server's msRemaining (server is authoritative).
 */
export function useCountdown(deadline: number | null, onExpire: () => void, tickMs = 100) {
  const [tick, setTick] = useState<{ deadline: number; left: number } | null>(null);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (deadline === null) return;
    let expired = false;
    const update = () => {
      const left = Math.max(0, deadline - performance.now());
      setTick({ deadline, left });
      if (left === 0 && !expired) {
        expired = true;
        clearInterval(id);
        onExpireRef.current();
      }
    };
    const id = setInterval(update, tickMs);
    const first = setTimeout(update, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [deadline, tickMs]);

  if (deadline === null) return null;
  // Ignore a reading from a previous deadline until the first tick of this one.
  return tick && tick.deadline === deadline ? tick.left : null;
}
