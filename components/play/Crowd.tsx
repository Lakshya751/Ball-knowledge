"use client";

import { memo } from "react";
import type { Tier } from "@/lib/types";

export type CrowdMood = "idle" | "tense" | "flight" | "cheer" | "groan";

const W = 360;
const H = 70;
const BOARD_H = 16;
const SKIN = ["#f1c7a5", "#d9a47c", "#a86f4c", "#7a4a2e", "#f5d6bd", "#c68b63"];

interface Fan {
  x: number;
  y: number;
  r: number;
  skin: string;
  shirt: "kit-1" | "kit-2" | "other";
  other: string;
  scarf: boolean;
  back: boolean;
  i: number;
}

/** Deterministic pseudo-random so every render draws the same crowd. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const FANS: Fan[] = (() => {
  const rand = rng(7);
  const out: Fan[] = [];
  const rows = [
    { y: 13, r: 4.2, n: 32, back: true },
    { y: 27, r: 5.2, n: 26, back: true },
    { y: 42, r: 6.4, n: 21, back: false },
  ];
  let i = 0;
  for (const row of rows) {
    const step = W / row.n;
    for (let k = 0; k < row.n; k++) {
      const pick = rand();
      out.push({
        x: step * (k + 0.5) + (rand() - 0.5) * step * 0.35 + (row.back ? step / 2 : 0),
        y: row.y + (rand() - 0.5) * 2,
        r: row.r,
        skin: SKIN[Math.floor(rand() * SKIN.length)],
        shirt: pick < 0.6 ? "kit-1" : pick < 0.82 ? "kit-2" : "other",
        other: ["#2b3a4a", "#5d6b78", "#e9ecef", "#1c1c1c"][Math.floor(rand() * 4)],
        scarf: !row.back && rand() < 0.35,
        back: row.back,
        i: i++,
      });
    }
  }
  return out;
})();

const shirtFill = (f: Fan) => (f.shirt === "other" ? f.other : `var(--${f.shirt})`);

/**
 * The home end behind the far goal. Purely decorative (aria-hidden): the
 * result is announced elsewhere. `beat` changes on every new reaction so the
 * CSS animations restart.
 */
export const Crowd = memo(function Crowd({
  mood,
  tier,
  beat,
  board,
}: {
  mood: CrowdMood;
  tier: Tier | null;
  beat: number;
  board: string;
}) {
  return (
    <div className="bk-crowd" data-mood={mood} data-tier={mood === "cheer" ? (tier ?? undefined) : undefined} aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" focusable="false">
        <defs>
          <linearGradient id="bk-stand" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#1b2430" />
            <stop offset="1" stopColor="#0d1218" />
          </linearGradient>
        </defs>
        {/* Terrace steps */}
        <rect x="0" y="0" width={W} height={H} fill="url(#bk-stand)" />
        {[8, 22, 36].map((y) => (
          <rect key={y} x="0" y={y} width={W} height="1.5" fill="#ffffff" opacity="0.06" />
        ))}
        <g key={beat}>
          {FANS.map((f) => (
            <g
              key={f.i}
              className={f.back ? "bk-fan bk-fan-back" : "bk-fan"}
              style={{ ["--i" as string]: Math.round((f.x / W) * 26) }}
            >
              {/* arms: down by default, raised when cheering */}
              <g className="bk-arms-up" stroke={f.skin} strokeWidth={f.r * 0.45} strokeLinecap="round">
                <line x1={f.x - f.r * 0.7} y1={f.y + f.r * 1.2} x2={f.x - f.r * 1.3} y2={f.y - f.r * 1.2} />
                <line x1={f.x + f.r * 0.7} y1={f.y + f.r * 1.2} x2={f.x + f.r * 1.3} y2={f.y - f.r * 1.2} />
              </g>
              <g className="bk-arms-head" stroke={f.skin} strokeWidth={f.r * 0.45} strokeLinecap="round" fill="none">
                <path d={`M${f.x - f.r * 0.8} ${f.y + f.r * 1.3} L${f.x - f.r * 1.2} ${f.y - f.r * 0.2} L${f.x - f.r * 0.3} ${f.y - f.r * 0.9}`} />
                <path d={`M${f.x + f.r * 0.8} ${f.y + f.r * 1.3} L${f.x + f.r * 1.2} ${f.y - f.r * 0.2} L${f.x + f.r * 0.3} ${f.y - f.r * 0.9}`} />
              </g>
              <rect
                x={f.x - f.r * 1.05}
                y={f.y + f.r * 0.8}
                width={f.r * 2.1}
                height={f.r * 3}
                rx={f.r * 0.7}
                fill={shirtFill(f)}
              />
              <circle cx={f.x} cy={f.y} r={f.r} fill={f.skin} />
              {f.scarf ? (
                <g className="bk-scarf">
                  <rect x={f.x - f.r * 2.2} y={f.y - f.r * 2.6} width={f.r * 4.4} height={f.r * 0.9} rx="1" fill="var(--kit-1)" />
                  <rect x={f.x - f.r * 0.9} y={f.y - f.r * 2.6} width={f.r * 0.9} height={f.r * 0.9} fill="var(--kit-2)" />
                  <rect x={f.x + f.r * 0.9} y={f.y - f.r * 2.6} width={f.r * 0.9} height={f.r * 0.9} fill="var(--kit-2)" />
                </g>
              ) : null}
            </g>
          ))}
        </g>
        {/* Pitch-side LED board */}
        <rect x="0" y={H - BOARD_H} width={W} height={BOARD_H} fill="#05080b" />
        <rect x="0" y={H - BOARD_H} width={W} height="1.5" fill="var(--kit-accent)" opacity="0.9" />
      </svg>
      <p key={`b-${beat}`} className="bk-led bk-num">
        <span>{board}</span>
      </p>
    </div>
  );
});
