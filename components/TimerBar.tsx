/** Big countdown bar. `msLeft` null = not started yet (shows a full bar). */
export function TimerBar({ msLeft, totalMs }: { msLeft: number | null; totalMs: number }) {
  const left = msLeft ?? totalMs;
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, left / totalMs)) : 0;
  const seconds = Math.ceil(left / 1000);
  const urgent = msLeft !== null && left <= 5000;
  // Announce only at a few milestones so screen readers are not flooded.
  const milestone = msLeft === null ? "" : seconds === 10 || seconds === 5 ? `${seconds} seconds left` : "";

  return (
    <div className="flex items-center gap-3">
      <div
        className="bk-timer-track flex-1"
        role="progressbar"
        aria-label="Time remaining"
        aria-valuemin={0}
        aria-valuemax={Math.round(totalMs / 1000)}
        aria-valuenow={seconds}
        aria-valuetext={`${seconds} seconds left`}
      >
        <div
          className="bk-timer-fill"
          data-urgent={urgent}
          style={{ transform: `scaleX(${fraction})`, transition: "transform 100ms linear, background-color 300ms ease" }}
        />
      </div>
      <span
        className="bk-display w-12 text-right text-3xl tabular-nums"
        style={{ color: urgent ? "var(--bk-danger)" : undefined }}
        aria-hidden="true"
      >
        {seconds}
      </span>
      <span className="bk-sr-only" aria-live="polite">
        {milestone}
      </span>
    </div>
  );
}
