# components/

OWNER: Frontend agent. Client components must import only types/constants from `lib/types.ts`
(never `lib/repo/*`, `lib/matching.ts` or `lib/scoring.ts`).

Concept: **The Kick**. Rarity is shown as distance down a portrait pitch (geometry in
`lib/client/pitch.ts`).

| Component | Role |
|---|---|
| `Shell` | Page frame on the pitch; header with home chip + `KitPicker`; imports `bk.css` |
| `pitch/PitchSvg`, `pitch/PitchBackdrop`, `pitch/Ball` | Pitch markings in metres, fixed backdrop, SVG ball |
| `KitPicker` | Kit chooser dialog (first visit on landing, or the "Kit" button); sets `--kit-*` vars |
| `HomeHero`, `HowToPlay` | Landing: ball on the penalty spot + "Kick off"; mini pitch with tier zones |
| `PlayGame` | Play state machine: daily → start → answer → finish |
| `play/KickStage` | Camera world + ball flight (Web Animations, transforms only), markers, celebration |
| `play/CommentaryBanner`, `play/Whistle` | Lower-third commentator line; referee whistle overlay |
| `TimerBar` + `useCountdown` | Countdown driven by the server's `msRemaining` |
| `ResultsView`, `results/MatchReport`, `results/ShotMap`, `ShareButton` | Scoreboard match report, shot map, share |

API access goes through `lib/client/api.ts` (`getGameApi()`), which falls back to the mock in
`lib/client/mock.ts` when `NEXT_PUBLIC_USE_MOCK_API=1` or a route returns 501.
