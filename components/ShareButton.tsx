"use client";

import { useState } from "react";
import type { PlayResult } from "@/lib/types";
import { browserShareEnv, buildShareText, shareText, type ShareOutcome } from "@/lib/client/share";

const MESSAGES: Record<ShareOutcome, string> = {
  shared: "Shared!",
  copied: "Copied to clipboard!",
  cancelled: "",
  failed: "Couldn't share automatically. Copy the text below.",
};

/** Shares the spoiler-free emoji grid (Web Share on mobile, clipboard elsewhere). */
export function ShareButton({ result }: { result: PlayResult }) {
  const [status, setStatus] = useState<ShareOutcome | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);

  async function onShare() {
    const text = buildShareText(result, window.location.origin);
    const outcome = await shareText(text, browserShareEnv());
    setStatus(outcome);
    setFallbackText(outcome === "failed" ? text : null);
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button type="button" className="bk-btn bk-btn-primary w-full max-w-xs" onClick={onShare}>
        Share result <span aria-hidden="true">📣</span>
      </button>
      <p role="status" className="min-h-5 text-sm font-semibold">
        {status ? MESSAGES[status] : ""}
      </p>
      {fallbackText ? (
        <textarea
          readOnly
          aria-label="Share text"
          className="bk-input h-32 text-base"
          value={fallbackText}
          onFocus={(e) => e.currentTarget.select()}
        />
      ) : null}
    </div>
  );
}
