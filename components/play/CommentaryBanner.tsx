import type { ReactNode } from "react";

/** Broadcast-style lower third that slides in with a commentator line. */
export function CommentaryBanner({ caption, children }: { caption: string; children?: ReactNode }) {
  return (
    <div className="bk-lower-third" aria-hidden="true">
      <div className="bk-lower-third-tag">
        <span>
          <span aria-hidden="true">🎙️</span>
          <br />
          Live
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-3 py-2">
        {children}
        <p className="text-[0.95rem] leading-snug font-semibold italic">“{caption}”</p>
      </div>
    </div>
  );
}
