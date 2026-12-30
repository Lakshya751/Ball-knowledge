"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { KITS, applyKit, kitById, loadKitId, saveKitId, DEFAULT_KIT_ID, type Kit } from "@/lib/client/kits";

/** A shirt drawn in the kit's colours (generic, no crest). */
export function Shirt({ kit, size = 44 }: { kit: Kit; size?: number }) {
  const id = `shirt-${kit.id}`;
  const p = kit.primary;
  const s = kit.secondary;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={id}>
          <path d="M16 5 L8 8 L2 17 L9 22 L12 19 L12 44 L36 44 L36 19 L39 22 L46 17 L40 8 L32 5 Q24 11 16 5 Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="48" height="48" fill={p} />
        {kit.pattern === "stripes" &&
          [12, 20, 28, 36].map((x) => <rect key={x} x={x - 2} y="0" width="4" height="48" fill={s} />)}
        {kit.pattern === "hoops" && [14, 24, 34].map((y) => <rect key={y} x="0" y={y} width="48" height="5" fill={s} />)}
        {kit.pattern === "sleeves" && (
          <>
            <rect x="0" y="0" width="12" height="48" fill={s} />
            <rect x="36" y="0" width="12" height="48" fill={s} />
          </>
        )}
        {kit.pattern === "halves" && <rect x="24" y="0" width="24" height="48" fill={s} />}
        {kit.pattern === "sash" && <path d="M8 0 L20 0 L44 48 L32 48 Z" fill={s} />}
      </g>
      <path
        d="M16 5 L8 8 L2 17 L9 22 L12 19 L12 44 L36 44 L36 19 L39 22 L46 17 L40 8 L32 5 Q24 11 16 5 Z"
        fill="none"
        stroke="#10202b"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Window event that opens the kit picker (e.g. from the results-page kit offer). */
export const OPEN_KIT_EVENT = "bk:open-kit";

/** Ask the header kit picker to open. */
export function openKitPicker() {
  try {
    window.dispatchEvent(new Event(OPEN_KIT_EVENT));
  } catch {
    // ignore
  }
}

/**
 * Header "Kit" button + picker dialog. Applies the stored kit on mount. It never
 * opens by itself: first-time players are offered it after their first game.
 */
export function KitPicker() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [kitId, setKitId] = useState(DEFAULT_KIT_ID);

  useEffect(() => {
    const kit = kitById(loadKitId());
    applyKit(kit);
    queueMicrotask(() => setKitId(kit.id));
    const onOpen = () => {
      try {
        dialogRef.current?.showModal();
      } catch {
        dialogRef.current?.setAttribute("open", "");
      }
    };
    window.addEventListener(OPEN_KIT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_KIT_EVENT, onOpen);
  }, []);

  function choose(kit: Kit) {
    setKitId(kit.id);
    saveKitId(kit.id);
    applyKit(kit);
  }

  function open() {
    try {
      dialogRef.current?.showModal();
    } catch {
      dialogRef.current?.setAttribute("open", "");
    }
  }

  function close() {
    saveKitId(kitId); // closing counts as choosing, so the kit offer won't nag again
    dialogRef.current?.close();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const i = KITS.findIndex((k) => k.id === kitId);
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = KITS[(i + delta + KITS.length) % KITS.length];
    choose(next);
    document.getElementById(`kit-${next.id}`)?.focus();
  }

  const current = kitById(kitId);

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="bk-chip bk-wiggle text-sm"
        aria-haspopup="dialog"
        aria-label={`Change kit (current: ${current.name})`}
      >
        <Shirt kit={current} size={24} />
        Kit
      </button>
      <dialog
        ref={dialogRef}
        className="bk-dialog m-auto"
        aria-labelledby="kit-title"
        onClose={() => saveKitId(kitId)}
        onClick={(e) => {
          if (e.target === dialogRef.current) close();
        }}
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <h2 id="kit-title" className="bk-display text-3xl">
              Pick your kit
            </h2>
            <p className="mt-1 text-sm" style={{ color: "var(--ink-soft)" }}>
              Colours your ball trail, shot map and scoreboard. Change it any time.
            </p>
          </div>
          <div role="radiogroup" aria-labelledby="kit-title" className="grid grid-cols-3 gap-2 sm:grid-cols-5" onKeyDown={onKeyDown}>
            {KITS.map((k) => (
              <button
                key={k.id}
                id={`kit-${k.id}`}
                type="button"
                role="radio"
                aria-checked={k.id === kitId}
                tabIndex={k.id === kitId ? 0 : -1}
                className="bk-kit-option"
                onClick={() => choose(k)}
              >
                <Shirt kit={k} />
                <span>{k.name}</span>
              </button>
            ))}
          </div>
          <button type="button" className="bk-btn bk-btn-primary" onClick={close}>
            Wear it <span aria-hidden="true">👕</span>
          </button>
        </div>
      </dialog>
    </>
  );
}
