/** Original classic football: white with dark panels. Decorative. */
export function Ball({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <radialGradient id="bk-ball-shade" cx="38%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#eef1f4" />
          <stop offset="100%" stopColor="#b9c2cc" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill="url(#bk-ball-shade)" stroke="#10202b" strokeWidth="3" />
      <polygon points="32,21 42.5,28.6 38.5,41 25.5,41 21.5,28.6" fill="#10202b" />
      <path
        d="M32 21 L32 6 M42.5 28.6 L56 24 M38.5 41 L47 53 M25.5 41 L17 53 M21.5 28.6 L8 24"
        stroke="#10202b"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path d="M26 4.5 L32 6 L38 4.5 L36 2 L28 2 Z" fill="#10202b" />
      <path d="M58.5 20 L56 24 L59 31 L61.5 27 Z" fill="#10202b" />
      <path d="M5.5 20 L8 24 L5 31 L2.5 27 Z" fill="#10202b" />
      <path d="M43 58 L47 53 L53.5 51 L50 56.5 Z" fill="#10202b" />
      <path d="M21 58 L17 53 L10.5 51 L14 56.5 Z" fill="#10202b" />
      <ellipse cx="24" cy="18" rx="6" ry="3.5" fill="#ffffff" opacity="0.7" transform="rotate(-30 24 18)" />
    </svg>
  );
}
