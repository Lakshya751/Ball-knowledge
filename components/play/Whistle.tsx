/** Referee's whistle overlay for time-up / full time. Decorative (announced elsewhere). */
export function Whistle({ label }: { label: string }) {
  return (
    <div className="bk-whistle" aria-hidden="true">
      <svg width="120" height="90" viewBox="0 0 120 90" focusable="false">
        <g className="bk-whistle-waves" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round">
          <path d="M92 22 Q102 12 112 18" style={{ transformOrigin: "92px 30px" }} />
          <path d="M96 36 Q108 34 116 40" style={{ transformOrigin: "92px 36px", animationDelay: "120ms" }} />
          <path d="M92 50 Q102 56 110 66" style={{ transformOrigin: "92px 44px", animationDelay: "240ms" }} />
        </g>
        <path
          d="M18 30 h52 a22 22 0 1 1 -22 22 v-2 h-30 a10 10 0 0 1 0 -20 z"
          fill="#d8dde3"
          stroke="#10202b"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <rect x="64" y="22" width="22" height="12" rx="3" fill="#d8dde3" stroke="#10202b" strokeWidth="5" />
        <circle cx="48" cy="52" r="7" fill="#10202b" />
        <path d="M14 40 q-10 4 -8 16" fill="none" stroke="#ff3b5c" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <p className="bk-display bk-outline text-5xl">{label}</p>
    </div>
  );
}
