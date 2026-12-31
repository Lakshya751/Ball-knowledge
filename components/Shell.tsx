import Link from "next/link";
import type { ReactNode } from "react";
import { KitPicker } from "./KitPicker";
import { Ball } from "./pitch/Ball";
import { PitchBackdrop } from "./pitch/PitchBackdrop";
import { SoundToggle } from "./SoundToggle";
import "./bk.css";

/**
 * Page frame: the whole app sits on a pitch. `backdrop={false}` lets a page
 * (the play screen) draw its own animated pitch instead.
 */
export function Shell({
  children,
  backdrop = true,
}: {
  children: ReactNode;
  backdrop?: boolean;
}) {
  return (
    <div className="bk bk-stripes relative flex min-h-full flex-1 flex-col">
      {backdrop ? <PitchBackdrop /> : null}
      <header className="relative z-20 mx-auto flex w-full max-w-lg items-center justify-between px-4 pt-3">
        <Link href="/" className="bk-chip" aria-label="Ball Knowledge home">
          <Ball size={22} />
          <span className="bk-display text-lg">Ball Knowledge</span>
        </Link>
        <div className="flex items-center gap-2">
          <SoundToggle />
          <KitPicker />
        </div>
      </header>
      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col px-4 pt-3 pb-8">{children}</main>
    </div>
  );
}
