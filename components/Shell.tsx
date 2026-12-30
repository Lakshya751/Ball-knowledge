import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./Logo";
import "./bk.css";

/** Page frame: themed background, compact header, centred mobile-first column. */
export function Shell({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className="bk flex min-h-full flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between px-4 pt-4">
        <Link href="/" className="flex items-center gap-2 rounded-md" aria-label="Ball Knowledge home">
          <Logo size={compact ? 28 : 32} />
          <span className="bk-display text-xl">
            Ball <span className="bk-brand">Knowledge</span>
          </span>
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-4 pb-10">{children}</main>
    </div>
  );
}
