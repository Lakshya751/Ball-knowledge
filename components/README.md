# components/

OWNER: Frontend agent. Client components must import only types/constants from `lib/types.ts`
(never `lib/repo/*`, `lib/matching.ts` or `lib/scoring.ts`).

| Component | Role |
|---|---|
| `Shell` | Page frame + header; imports `bk.css` (theme tokens, dark mode, motion) |
| `Logo`, `TierBadge`, `HowToPlay` | Presentational (server-safe) |
| `HomeHero` | Landing date + CTA / "see results" (client; reads clock + localStorage after mount) |
| `PlayGame` | Play screen state machine: daily → start → answer → finish (client) |
| `TimerBar` + `useCountdown` | Countdown driven by the server's `msRemaining` |
| `ResultsView`, `ShareButton` | Results breakdown + spoiler-free emoji share |

API access goes through `lib/client/api.ts` (`getGameApi()`), which falls back to the mock in
`lib/client/mock.ts` when `NEXT_PUBLIC_USE_MOCK_API=1` or a route returns 501.
