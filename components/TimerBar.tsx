/** Chunky countdown bar. `msLeft` null = not started yet (shows a full bar). */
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
          style={{ transform: `scaleX(${fraction})`, transition: "transform 100ms linear" }}
        />
      </div>
      <span
        className="bk-digit text-2xl"
        style={urgent ? { color: "var(--danger)", textShadow: "0 0 10px rgb(255 59 92 / 0.6)" } : undefined}
        aria-hidden="true"
      >
        {String(seconds).padStart(2, "0")}
      </span>
      <span className="bk-sr-only" aria-live="polite">
        {milestone}
      </span>
    </div>
  );
}
