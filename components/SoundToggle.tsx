"use client";

import { useSyncExternalStore } from "react";
import { SOUND_EVENT, setSoundEnabled, soundEnabled } from "@/lib/client/sfx";

function subscribe(cb: () => void) {
  window.addEventListener(SOUND_EVENT, cb);
  return () => window.removeEventListener(SOUND_EVENT, cb);
}

/** Header speaker button. Sound is off until the player turns it on. */
export function SoundToggle() {
  const on = useSyncExternalStore(subscribe, soundEnabled, () => false);
  return (
    <button
      type="button"
      className="bk-chip bk-wiggle"
      aria-pressed={on}
      aria-label={on ? "Sound on. Tap to mute" : "Sound off. Tap to turn on"}
      title={on ? "Mute" : "Turn sound on"}
      onClick={() => setSoundEnabled(!on)}
    >
      <span aria-hidden="true" className="text-lg leading-none">
        {on ? "🔊" : "🔇"}
      </span>
    </button>
  );
}
