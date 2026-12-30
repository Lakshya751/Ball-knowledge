/** Original mark: a ball in a chalk centre circle. Decorative (the wordmark carries the name). */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="var(--bk-pitch)" />
      <circle cx="32" cy="32" r="24" fill="none" stroke="var(--bk-chalk)" strokeWidth="2.5" opacity="0.55" />
      <line x1="32" y1="4" x2="32" y2="60" stroke="var(--bk-chalk)" strokeWidth="2.5" opacity="0.55" />
      <circle cx="32" cy="32" r="13" fill="var(--bk-chalk)" />
      <polygon points="32,25.5 38.2,30 35.8,37.3 28.2,37.3 25.8,30" fill="var(--bk-pitch-deep)" />
      <path
        d="M32 25.5 V19.5 M38.2 30 L44 28 M35.8 37.3 L39.5 42.5 M28.2 37.3 L24.5 42.5 M25.8 30 L20 28"
        stroke="var(--bk-pitch-deep)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="51" cy="13" r="5" fill="var(--bk-accent)" />
    </svg>
  );
}
