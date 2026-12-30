"use client";

import { useState } from "react";

/**
 * LOCAL TESTING ONLY: "Play again" button. Renders nothing in production builds
 * (Next.js inlines NODE_ENV, so this is compiled away on the live site).
 * Resets the server-side device id, clears saved progress/results in this
 * browser (the kit choice is kept) and starts the next practice round.
 */
export function DevReplayButton() {
  const [busy, setBusy] = useState(false);
  if (process.env.NODE_ENV === "production") return null;

  async function replay() {
    setBusy(true);
    try {
      await fetch("/api/dev/reset", { method: "POST" });
    } catch {
      // Still clear local state below; the server reset is best-effort.
    }
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith("bk:") && k !== "bk:kit") keys.push(k);
      }
      keys.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // Storage unavailable (private mode etc.) – nothing to clear.
    }
    // Full page load on purpose: drops all in-memory client state from the old play.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/play";
  }

  return (
    <button
      type="button"
      onClick={replay}
      disabled={busy}
      className="bk-btn w-full max-w-xs border-2 border-dashed"
      title="Only visible when running locally"
    >
      {busy ? "Resetting…" : "🧪 Play again (test mode)"}
    </button>
  );
}
