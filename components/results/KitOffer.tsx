"use client";

import { startTransition, useEffect, useState } from "react";
import { DEFAULT_KIT_ID, KIT_CHANGE_EVENT, loadKitId, saveKitId } from "@/lib/client/kits";
import { openKitPicker } from "../KitPicker";

/**
 * Small "Pick your kit" prompt shown on results after a player's first finished
 * game (only while they have never chosen a kit). Replaces the old first-visit
 * popup that covered the landing page.
 */
export function KitOffer() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    startTransition(() => setShow(loadKitId() === null));
    const onChange = () => setShow(loadKitId() === null);
    window.addEventListener(KIT_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(KIT_CHANGE_EVENT, onChange);
  }, []);

  if (!show) return null;
  return (
    <aside className="bk-card bk-rise flex items-center gap-3 p-3" aria-label="Pick your kit">
      <span className="text-3xl" aria-hidden="true">
        👕
      </span>
      <div className="min-w-0 flex-1">
        <p className="bk-display text-lg">Pick your kit</p>
        <p className="text-sm leading-snug" style={{ color: "var(--ink-soft)" }}>
          Colour your ball trail, shot map and scoreboard.
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <button type="button" className="bk-btn bk-btn-primary" style={{ minHeight: 40, fontSize: "1rem", padding: "0.3rem 0.9rem" }} onClick={openKitPicker}>
          Choose
        </button>
        <button
          type="button"
          className="text-xs font-bold underline underline-offset-2"
          onClick={() => {
            saveKitId(DEFAULT_KIT_ID);
            setShow(false);
          }}
        >
          Not now
        </button>
      </div>
    </aside>
  );
}
