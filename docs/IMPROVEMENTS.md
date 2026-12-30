# Ball Knowledge: improvement plan

Product review, 30 Dec 2026. I played the game through the API (`curl` with a cookie jar, three fresh plays), through the in-process service (about 150 matching probes against the seeded answer sets), and in a headless mobile browser (375×740). I read PLAN.md, docs/API.md, `lib/**`, `app/**`, `components/**` and the prompt bank. No code was changed.

## Verdict

The core works and has real personality. The matching is better than most trivia games (`Columbia`, `Ronaldhino`, `Etoo`, `Bousquets`, `Cruijff` and `Hibs` are all accepted, and `Kane` correctly doesn't fuzzy-match to Kaká). The server is authoritative, and the kick-down-the-pitch metaphor turns "rarity" into something you can feel. It is **not ready for a public launch**, for three reasons:

1. **There is only enough content for 5 days.** The bank has 35 prompts, scheduled for 1–5 Jan 2027.
2. **Players have no reason to come back** beyond the daily reset. There are no streaks, no stats, no way to see yesterday's final score and no friends.
3. **The most important rule is never explained.** Your *first* correct answer locks in the prompt, so you should go rare first and fall back to a safe answer.

There are also cheap integrity holes. All 7 prompts are sent before any clock starts, and clearing cookies gives you a replay. The first 30 days should go to content operations, onboarding, and a retention and share loop. Leagues and party mode can wait.

---

## Fix before launch

Each item has steps to reproduce. **B** = blocker, **H** = high, **M** = medium.

| # | Sev | Issue | Steps to reproduce |
|---|---|---|---|
| F1 | B | **The prompt schedule runs out on 6 Jan 2027.** `data/prompts/schedule.json` covers 5 dates (35 prompts). Locally the memory repo hides this by reusing the earliest day. The Postgres backend has no such fallback, so production returns `404 no_daily` ("No match scheduled today"). | Look at `schedule.json`. On the Postgres backend, `GET /api/daily` on 2027-01-06 returns `no_daily`. |
| F2 | B | **All 7 prompts are revealed before any clock starts.** `GET /api/daily` returns every prompt's text, so anyone can read them in the network tab, research the answers and then play. The 20 s timer is the game's only defence against cheating, and this bypasses it. | `curl -c j -b j localhost:3000/api/daily` lists all 7 `text`s. Then call `POST /api/start` for each prompt whenever you're ready. |
| F3 | H | **Clearing cookies gives a replay, and replays skew rarity.** Each play adds to the answer counts, so one person can play 5 times and push the shares around. They can also learn the prompts on the first run and score 100s on the second. | `curl localhost:3000/api/daily` with no cookie jar returns a new `playId` every time. |
| F4 | H | **Reloading mid-game corrupts the play screen.** After a reload, PTS goes back to `000` and prompts you already scored show as misses. Reloading during the 2–3 s celebration after a correct answer (or the OS killing the tab) is worse: you land back on the scored prompt with its clock still running. Typing shows "You've already tried 'X'". It then times out and shows a grey "miss" dot, but the results page says you scored. | Play `/play`, answer prompt 1 correctly, and reload within about 3 s. You'll see `PROMPT 1/7`, 14 s left, PTS 000. Let it run out: the dot turns grey, but the results page shows Brazil, 40. Cause: `PlayGame.tsx` initialises `outcomes`/`points` as misses/0, and `saveProgress` only advances inside the delayed `advance()`. |
| F5 | H | **You can't see your final score after midnight UTC.** `/results` only loads `todayUtc()`, and there is no `/results/[date]` page. Scores are recomputed at midnight, but nobody can see the final numbers, so the "come back tomorrow for your final score" hook is lost. | Finish a play at 23:58 UTC and open `/results` at 00:01. It says "No match yet". |
| F6 | H | **The results page shows "X% of players said this" using the prior, not real players.** With one player in total, the results said "13% of players said this" and listed my own answer at 9% under "Most common answers". | Do a fresh reset, play one answer, finish, open `/results`. Also: `GET /api/results/<today>` returns `totalAnswers: 1` with `share: 0.086`. |
| F7 | H | **An ambiguous name is a dead end.** `Ronaldo` (Ballon d'Or) and `Muller` (World Cup top scorers) are rejected as "ambiguous" and cost time. Both candidates are valid answers, so offering a choice leaks nothing. It's also inconsistent: `Ronaldo` → R9 is accepted on Barcelona and Real Madrid. | Ballon d'Or prompt: enter `Ronaldo` → `reason: "ambiguous"`. |
| F8 | M | **Common football nicknames are missing:** `Xabi`, `Busi`, `SAF`, `Kaiser Franz`, `Toto` (Schillaci) and `Il Fenomeno` are all "unrecognized". | Spain 2010 → `Xabi`. PL managers → `SAF`. WC top scorers → `Toto`. |
| F9 | M | **A wrong answer clears the input,** so fixing a one-letter typo means retyping the whole name under a 20 s clock. | Type `Fgio` and shoot. The field is empty again. |
| F10 | M | **Skip sits next to Shoot with no confirmation or undo.** One mis-tap on a phone forfeits the prompt immediately (`advance(0)`). | Tap Skip. The next prompt loads at once. |
| F11 | M | **The rules leave out the key mechanic.** How to Play says "Type any right answer. Wrong guesses only cost time." It never says that the *first* correct answer ends the prompt, so going rare first is the whole strategy. The mini-pitch alt text also says "four scoring zones", but there are five tiers. | Read the landing page. Then answer `Pep` (Header) and try `Ancelotti`: you get `alreadyUsed`. |
| F12 | M | **The kit picker opens before a first-time player sees anything else,** covering the title and rules. | Open `/` in a fresh browser. |
| F13 | M | **Kick distance doesn't reflect rarity.** The distance in metres is a hash of the prompt id within the tier zone (`landingFor`), so every Tap-in on a prompt travels the same "30m". It looks precise but carries no information. | Two players who give different Tap-in answers on the same prompt both see the same distance. |
| F14 | M | **The share text is confusing and can't be compared between players.** The headline is "Ball Knowledge FC 0–0 2026-12-30": the opponent is always 0, most shares will read 0–0 or 1–0, and the date is in ISO format with no game number. The shared points are provisional and change at midnight without telling anyone. | Finish with no Top Bin or Ball Knowledge answers and press Share. |
| F15 | M | **Some day-one scores look wrong to a fan.** Fernando Torres is Top Bin (85) for Spain 2010, Pellegrini is Ball Knowledge (100) for PL-winning managers, Spurs is a Screamer among PL clubs, and Casillas scores 65 while Iniesta scores 10. Early players will decide the scoring is broken. | Probe the matcher on a fresh repo (`spain-2010-squad` → `Torres`). |
| F16 | M | **Some answer-set edge cases are undocumented.** `Di Stéfano` on Barcelona and Real Madrid is the most famous edge case in football trivia, and it is rejected with no note. The club-overlap sets include youth spells (the notes admit this). | Barcelona and Real Madrid → `Di Stefano` returns `not-in-answer-set`. |
| F17 | M | **The daily resets at midnight UTC,** which is 4 pm in Los Angeles and 1 am in the UK in summer. The landing date can show "tomorrow" for players in the Americas. | Open `/` at 19:00 New York time. |

Performance (not reproduced, because the memory backend is in-process): each `POST /api/answer` on Postgres makes about 8 sequential PostgREST round trips (play, schedule, start, submissions, two name lookups, counts, insert). The trigger-maintained `answer_tallies` row for "Messi" will be a hot spot when traffic spikes at midnight. Before launch, combine these into a single `submit_answer` RPC and load-test 500 answers/s.

---

## Idea backlog

Effort: S ≤ 2 days, M ≤ 2 weeks, L > 2 weeks. The top 10 are ranked. The rest are unranked.

| Rank | Idea | Why it matters for this game | Effort | Impact | Dependencies |
|---|---|---|---|---|---|
| 1 | **Content engine for 365 days**: generators plus an editorial calendar plus a review loop for rejected answers | 35 prompts is 5 days. A year needs about 2,555 slots, or about 1,000 unique prompts if each is reused after 6 months or more. Variety is the product. | L | high | Wikidata tools in `data/prompts/tools`, a review UI |
| 2 | **Onboarding: 3-line rules, a practice prompt, kit picker moved after the first game** | The "first correct answer locks in, so go rare first" rule is the strategy, and nobody is told it. Day-1 retention depends on the first game making sense. | S | high | F11, F12 |
| 3 | **Streaks, stats and a "yesterday's final" report** | No reason to come back is the biggest retention gap. Final scores are recomputed but never shown (F5). | M | high | `/results/[date]`, local or then server stats |
| 4 | **Share card v2**: game number, percentile ("Top 7%"), clear tier line, OG image | Sharing is the growth engine for daily games. The current headline confuses people, and the score isn't comparable between players. | S–M | high | percentile in `PlayResult` |
| 5 | **"Did you mean…?" chooser plus an "I was robbed" appeal** | Rejected correct answers make players quit. Turning the review of rejected answers into a daily operation fixes aliases at scale. | M | high | an `ambiguous` response with candidate ids, a review queue |
| 6 | **Post-match reveal**: rarest answers given, and valid answers "nobody said" | Pointless proved that "I knew that!" moments drive talk. At the moment only the 10 most *common* answers are shown. | S | high | API: `rarestAnswers`, `unsaidSample` |
| 7 | **Friend leagues** (code-based mini-leagues, daily and weekly tables) | Football fans already compete in group chats and fantasy mini-leagues. Leagues turn a solo habit into a social one. | L | high | lightweight accounts, anti-cheat F2/F3 |
| 8 | **Fanbase table**: "Which club's fans have the most ball knowledge?" | Makes the kit picker meaningful, and gives fan accounts and podcasts a reason to rally their followers (built-in marketing). | M | high | pick a club (generic name, no crests), aggregate by club |
| 9 | **Continuous distance as tiebreaker**: metres = f(−log share) | Fixed tiers are legible, but 7×100 ties at the top are likely. Distance keeps the five-tier simplicity and separates rare from very rare. | S | med | F13 |
| 10 | **PWA install plus an opt-in daily reminder** (push, or email as fallback) | The habit trigger. Web push on iOS only works for installed web apps, so the app needs an install prompt. | M | med | manifest, service worker, a push provider |
| – | Archive / practice mode (unscored past dailies) | Gives new players a way to learn, and is the natural paid feature | M | med | content engine |
| – | Party mode (room, take turns, eliminated on a repeat or timeout) | A good fit for pubs and watch parties, but it needs real-time infrastructure | L | med | Supabase Realtime |
| – | Themed weeks and matchday specials (derby day, transfer deadline, tournament weeks) | Topical prompts get shared and give marketing a reason to post | S per week | med | content engine |
| – | Monthly seasons with a "Golden Boot" table and badges | Gives a fresh start when a streak breaks, and something long-term to chase | M | med | accounts |
| – | Extended-time accessibility setting (for example 40 s, flagged on the share card) | Under WCAG 2.2.1, a single-player timer generally needs to be adjustable | S | med | – |
| – | Women's football, more leagues and more languages | Widens the audience. The current bank is mostly World Cup and English football. | M | med | content engine |
| – | Hard mode: one shot per prompt, no fallback | Something for experts that also reduces ties | S | low | – |
| – | Kit unlocks for streak milestones | Cheap cosmetic rewards that already fit the kit system | S | low | streaks |
| – | Sound: crowd swell, whistle, net ripple (off by default) | More feel when a shot lands | S | low | – |

### Why this order

The ranking puts launch-critical items first, then cost per unit of gain in day-1, day-7 and day-30 retention and in shares.

- **#1 is a launch blocker.** Without content there is no game after 5 January.
- **#2 and #3 are the cheapest retention levers.** #2 fixes day-1 retention: people who don't understand the rule feel cheated by a 10-point answer. #3 creates a reason to come back. Duolingo reports that learners on a 7-day streak are 2.4× more likely to return the next day.
- **#4 is the growth engine.** Wordle's spoiler-free grid drove its spread. The current share text confuses rather than invites.
- **#5 and #6 protect the feeling of fairness and add "I knew that!" moments.** Matching frustration and "how was that not right?!" are what players complain about in trivia games.
- **#7 and #8 have the highest ceiling,** but they need accounts and integrity work (F2, F3) first, so they come after the basics.
- **#9 and #10 are polish and reach.** #10 is lower than you might expect because iOS only allows web push for installed apps, which limits opt-in.

---

## Specs for the top 3

### 1. Content engine: 365 days of prompts

**User story.** As the content editor, I want to produce and verify a week of balanced dailies in under 2 hours, so the game never repeats itself and never runs dry.

**How it works**
- **Prompt families, each produced by a generator:**
  - club A + club B overlap (about 400 viable pairs)
  - World Cup / Euro / AFCON squads by year (about 150)
  - players of nationality X who played for club Y
  - trophy winners (club and manager)
  - "played in league X for 3+ clubs"
  - shirt-number legends ("wore the 10 for Brazil at a World Cup")
  - captains of national teams
  - stadiums and hosts
- **A fixed daily template,** each slot with a target answer-set size (≥ 15 wherever rarity matters; avoid 8–10 answer sets like world-cup-winners or copa-america except as slot 1):
  - slot 1: easy and global
  - slots 2–3: club or league
  - slot 4: international
  - slot 5: era or history
  - slot 6: topical (that week's fixtures)
  - slot 7: deep cut
- **Variety rules:** at most 2 World Cup prompts per week, at least 2 non-English leagues per week, women's football at least once a week, and no category repeated on consecutive days.
- **A daily alias review:** the top 50 rejected inputs (already stored as `submissions` with `isCorrect=false`) are grouped by normalized text. The editor gets a one-click choice for each: add an alias / accept as a valid answer (re-score that day's plays) / ignore.

**Data and API changes**
- `prompts`: add `family`, `answerCount`, `tags[]`, `lastScheduledAt`, `reviewStatus` (draft / verified / scheduled).
- A new `alias_review` table (prompt, normalized input, count, decision, decidedBy).
- A scheduler script that fills empty dates from verified prompts under the variety rules and warns 14 days before the schedule runs out (fixes F1).
- `POST /api/admin/alias` behind an admin secret, which adds the alias and calls `recomputeDay` if the answer was accepted.
- A calibration day: before a prompt goes live, have about 30 beta testers play it so the prior is replaced by real shares (fixes F15). Store this as `prompt_answers.seedCount`.

### 2. Onboarding and rule clarity

**User story.** As a first-time player arriving from a friend's share, I want to understand in 10 seconds that rarer is better and that my first right answer locks in, so my first score feels earned and not random.

**How it works**
- The landing page keeps the hero but swaps the tagline for three lines with icons:
  - "7 questions · 20 seconds each"
  - "Your first right answer locks in: go rare first, fall back if you have to"
  - "Fewer fans say it = further it flies (10 → 100)"
- The first visit starts with one **unscored warm-up prompt** ("Name a country that has won the World Cup") that shows the full loop: a wrong guess (input kept and selected, F9), a correct answer, the tier, the distance, and a callout reading "Most players said Brazil (Tap-in). Uruguay would have been a Top Bin!". After that, "Kick off the real one".
- The kit picker moves to the results screen after the first game ("Pick your colours for tomorrow"), fixing F12.
- Skip becomes press-and-hold or asks for a second tap within 2 s (F10).
- Add a 2 s "read" beat before the clock starts. The prompt appears with "3‑2‑1" and the input unlocks on the whistle. This makes 20 s fair on mobile, where typing a name takes 4–6 s.

**Data and API changes**
- None for the warm-up: it's a client-only constant prompt, and the mock matcher already exists in `lib/client/mock.ts`.
- Store `bk:onboarded` in localStorage.
- Optional analytics events: `onboard_start`, `warmup_done`, `first_play_finish`.
- Together with F2: `GET /api/daily` returns only `{id, position, timeLimitSeconds}`, and `POST /api/start` returns `text`. The prompt text is then only revealed when its clock starts, and the read beat is included in `startedAt`.

### 3. Streaks, stats and yesterday's final report

**User story.** As a regular player, I want to see my streak, my season stats and yesterday's final score (with what changed overnight), so I have a reason to open the game every day before I even play.

**How it works**
- **Landing page for a returning player:**
  - a top card: "🔥 12-day streak · Yesterday FINAL: 455 (was 420), Top 9%"
  - a "See yesterday's report" link
  - "Kick off"
- **Results page:**
  - a stats drawer with games played, current and best streak, average score, a tier histogram (how many Tap-ins … Ball Knowledges) and best-ever answer
  - a 7-day bar chart of scores
- **A streak counts any finished daily,** even with 0 points. One automatic "rest day" per 7 days keeps the streak alive (Duolingo's freezes show that a forgiving streak keeps players).
- **`/results/[date]`** shows the final version: final tiers, a "+35 since you played" diff, rarest answers and the full post-match reveal (#6).

**Data and API changes**
- **Phase 1 (no accounts):** compute the streak and stats on the server per `bk_device` from `plays`. Add `GET /api/me/stats` → `{ currentStreak, bestStreak, played, avgScore, tierCounts, last7: [{date, total, final}] }`.
- **Add** `GET /api/results/:date` support to the UI through a new `app/results/[date]/page.tsx` (fixes F5). Add `provisionalTotal` to `PlayResult` so the diff can be shown.
- **Add** `percentile` (0–100, final only) to `PlayResult`, computed in `recomputeDay` over finished plays. It's also used by the share card (#4).
- **Phase 2:** optional sign-in (magic link) that merges device plays into an account, so stats survive changing phone. This is also needed for leagues (#7).

---

## Notes on design questions you raised

- **Fixed tier points and ties.** Keep the five tiers for readability, but they cause two problems:
  1. **The 10 → 40 jump is harsh.** A correct Tap-in feels like a punishment. Consider 25/45/65/85/100.
  2. **The top end ties.** On a 47-answer prompt, every expert lands under 1%.

  Ties are fine between friends but bad for league tables. Add the continuous distance (#9) as the visible tiebreaker and keep `msElapsed` (already stored) as a hidden second tiebreaker.

  Pointless shows the risk of purely additive rarity scoring. Here a miss scores 0 and an obvious answer scores 10, so going for a rare answer costs very little. That is the right incentive *as long as players know the lock-in rule*.
- **The 20 s timer.** Keep it, but add the read beat and keep the input text after a wrong guess (F9). Prompts with long time-bound wording ("…title (up to and including 2025/26)") eat 3–4 s of reading. Move the time-bound into a small subtitle.
- **Keep guessing.** It's a good rule: it creates the "rare first, safe fallback" tension. Make it explicit, and say on screen that a "not-in-answer-set" guess still counts toward the 30-attempt cap.
- **Anti-cheat.** Fix F2 (reveal text on start) and F3:
  - Rate-limit new devices per IP and day.
  - Count only the first play per IP/UA fingerprint toward rarity.
  - Require sign-in to appear in league tables.

  Also, `unrecognized` and `not-in-answer-set` responses leak which names are in the entity database. That's acceptable, but merge them into one reason once leagues exist.
- **Monetisation (without ruining it).** The daily stays free and ad-free during play, as with NYT Games, whose daily Wordle is still free.
  - A "Season Ticket" subscription (about £2–3/month) for the archive, unlimited practice, advanced stats, extra kits, and leagues with more than 20 members.
  - Sponsored themed weeks with a clearly labelled partner, never inside the 20 s window.
  - No betting sponsors: they bring age-gating and regulatory risk and damage trust.
- **Launch and marketing.**
  - Launch on a big fixture weekend, not on 1 January.
  - Seed football Reddit, Discord and fan-podcast communities using the fanbase table (#8): "Can [club] fans prove they have ball knowledge?"
  - Short-video creators are a natural fit: "ball knowledge" is already a football-internet catchphrase.
  - Run topical prompt drops (transfer deadline day, Ballon d'Or night).
  - Use generic kits, no crests or league marks, to stay clear of licensing problems.

## Sources

- Wordle's growth (one daily puzzle, spoiler-free share grid, no ads or sign-up): [Smithsonian](https://www.smithsonianmag.com/smart-news/heres-why-the-word-game-wordle-went-viral-180979439/), [NPR](https://npr.org/2022/01/12/1071840091/wordle-word-game-tips), [Webflow: How Wordle won the internet](https://webflow.com/blog/wordle-design)
- Streak retention data: [Duolingo streak research](https://blog.duolingo.com/duolingo-streak-research/), [How the Duolingo streak builds habit](https://blog.duolingo.com/how-duolingo-streak-builds-habit), [Improving the streak](https://blog.duolingo.com/improving-the-streak)
- Rarity-scored sports trivia (fans chasing low rarity scores, sharing results): [Immaculate Grid: Baseball-Reference Bullpen](https://www.baseball-reference.com/bullpen/Immaculate_Grid), [InsideHook](https://www.insidehook.com/sports/immaculate-grid-obsession), [The Rarity Score (Substack)](https://dougglanville.substack.com/p/the-rarity-score), [Tom's Guide](https://www.tomsguide.com/opinion/forget-wordle-immaculate-grid-is-my-daily-gaming-fix)
- Daily football grid games and fan culture: [Bonus.com: daily sports grid games in 2026](https://www.bonus.com/news/how-daily-sports-grid-games-took-over-fan-culture-in-2026/)
- Survey-based rarity scoring and its critique: [Pointless (Wikipedia)](https://en.wikipedia.org/wiki/Pointless), [The Aperiodical: How to win at Pointless](https://aperiodical.com/2013/07/how-to-win-at-pointless/)
- Freemium model for daily puzzles: [NYT Games subscription help](https://thenewyorktimeshelpcenter.helpjuice.com/360052272251-New-York-Times-Games-Subscription), [TechCrunch: Wordle archive for subscribers](https://techcrunch.com/2024/05/07/nyt-games-wordle-archive-access-1000-past-puzzles/), [Axios: games and NYT growth](https://www.axios.com/2024/01/29/wordle-nyt-games-news-media-layoffs)
- Web push on iOS for installed web apps only: [WebKit: Web Push for Web Apps on iOS and iPadOS](https://webkit.org/?p=13878)
- Timer accessibility: [W3C Understanding SC 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html)
