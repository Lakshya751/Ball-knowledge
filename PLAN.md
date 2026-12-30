# Ball Knowledge — Build Plan

A daily football (soccer) trivia game where **rare correct answers score more points**.
The mechanics are inspired by rarity-scored daily trivia games. The name, branding, art and questions are all our own.

---

## 1. The game

### Core loop (the Daily)
- Every player gets the **same 7 prompts** each day. Each player gets **one attempt per day**.
- Each prompt is an open-ended list question with many valid answers, for example:
  - "Name a player who played for both Barcelona and Real Madrid"
  - "Name a country that has reached a World Cup semi-final"
  - "Name a goalkeeper who has played in the Premier League"
  - "Name a club that has won the Champions League / European Cup"
- **About 20 seconds per prompt.** A wrong answer doesn't end the prompt, but the clock keeps running.
- **Scoring is based on rarity:** `points = f(share of players who gave the same answer)`. "Messi" for a Barcelona question scores low and "Bojan" scores high.
- **Rarity tiers** (our own names): Tap-in → Header → Screamer → Top Bin → **Ball Knowledge** (the rarest tier).
- **Daily reset** at midnight UTC (this can be changed later).
- **Share card:** an emoji grid showing the tier you hit on each prompt, which drives growth the way Wordle-style games do.

### Later modes (after the MVP)
- **Party mode:** players in a room take turns answering the same prompt. You're out if you repeat an answer or time runs out.
- **Unlimited / Archive:** play past dailies.
- **Themed weeks:** World Cup, Premier League, Serie A, and so on.

### Scoring: five tiers, fixed points, by rank
Answers are sorted from most to least common. Each answer's tier depends on where it falls in that list, measured by the share of all players' answers it accounts for:

```
Tier             Where it falls in the most-common-first list      Points
Tap-in           the answers that make up the first 50% of all answers      10
Header           the next 25% (50–75%)                              40
Screamer         the next 13% (75–88%)                              65
Top Bin          the next 9% (88–97%)                               85
Ball Knowledge   the last 3%: the answers almost nobody gives       100
```
Ranking within each prompt, rather than using raw percentages, keeps scores reliable whether a prompt has 8 answers or 88. Famous answers (Brazil, Spain, Man United) are always cheap, and only genuinely obscure answers reach 100. The same rule applies to the day-one estimate and to real player answers.

**The cold start problem:** on day one, nobody has answered yet. Until a prompt has about 200 answers, we blend real answer counts with a **prior based on popularity**, using (popularity × weight)^1.5, because real answers cluster heavily on the few most famous names (Wikipedia page views and appearance counts for each player or club). This means the first players still get sensible scores. Scores are **recomputed at the end of the day**, and the share card shows the final results.

---

## 2. The hard part: football data and answer checking

This is where most of the effort goes, more than the UI.

| Need | Source |
|---|---|
| Players, clubs, transfers, appearances | Transfermarkt datasets (dcaribou/transfermarkt-datasets, open on Kaggle/GitHub) |
| Competitions, winners, World Cups | openfootball (public domain), Wikidata SPARQL |
| Popularity prior | Wikipedia page view API |
| Name aliases ("Ronaldinho", "R. Gaúcho", "Ronaldo de Assis Moreira") | Wikidata labels and aliases plus our own alias table |

**Answer matching pipeline:**
1. Normalize the input: lowercase it, strip accents (Mbappé → mbappe), and remove punctuation.
2. Look for an exact match against the alias table for the prompt's answer set.
3. Fall back to fuzzy matching (trigram or Levenshtein, with a threshold) so spelling slips are accepted.
4. If the input is ambiguous (for example, "Ronaldo"), map it to the most likely valid entity, or ask the player to be more specific.
5. Log every rejected answer. Reviewers look through them each day and add new aliases.

**Prompt pipeline:** a script builds each prompt's **valid answer set** from the database, for example with a SQL query for "played for club A AND club B". A human reviews and schedules the prompts. Answer sets are frozen when a prompt is published.

---

## 3. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | **Next.js (App Router) + TypeScript + Tailwind** | It's quick to build with, is mobile-first, and hosts for free on Vercel |
| Backend | Next.js API routes / server actions | No separate server is needed |
| Database | **Supabase (Postgres)** + `pg_trgm` | Postgres handles fuzzy matching (`pg_trgm`), and Supabase includes auth and row-level security |
| Anonymous play | A device ID cookie, with optional sign-in later | No account is needed to play the Daily |
| Data ETL | Python scripts in `/data` | Loads the Transfermarkt CSV and Wikidata data into Postgres |
| Anti-cheat | Server-side timer and answer checking, with answer sets never sent to the client | Players can't see the answers by opening the browser's developer tools |
| Hosting | Vercel + Supabase free tiers | It costs $0 to start |
| CI | GitHub Actions (lint, typecheck, tests) | Runs automatically on every push |

### Repo layout
```
ball-knowledge/
├── app/                 # Next.js pages: /, /play, /results, /archive
├── components/          # PromptCard, Timer, AnswerInput, ShareCard
├── lib/
│   ├── scoring.ts       # rarity formula + tiers
│   ├── matching.ts      # normalize + alias + fuzzy match
│   └── db.ts
├── supabase/migrations/ # schema SQL
├── data/                # Python ETL + prompt generators
├── tests/
└── .github/workflows/ci.yml
```

### Core tables
`entities` (player, club, country), `aliases`, `prompts`, `prompt_answers` (the valid answer set), `daily_schedule`, `plays`, `submissions` (prompt, entity, device, time in ms), and `answer_counts` (a materialized view for computing rarity).

---

## 4. Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Repo, CI, Next.js skeleton, Supabase project | The app deploys to Vercel |
| M1 | Data ETL: players, clubs, nations, aliases loaded | Queries like "played for A & B" return correct lists |
| M2 | Answer matching plus 30 hand-checked prompts | More than 95% of test inputs are matched correctly |
| M3 | Playable Daily: 7 prompts, timer, scoring, results | A full run works end to end on a phone |
| M4 | Rarity: popularity prior, live counts, end-of-day recompute, share card | Scores look sensible on day one |
| M5 | Polish and launch: animations, how-to-play, SEO, analytics | Ready to share publicly |
| M6 | Party mode (real-time, using Supabase Realtime) | 2–10 players can play a room together |

---

## 5. Agents: how many and what each does

**I recommend 5 agents**, plus you as product owner and reviewer. More agents than that would start editing the same files and getting in each other's way. Fewer would put the data work on the critical path.

| # | Agent | Owns | Main milestones |
|---|---|---|---|
| 1 | **Architect / Lead** | Repo setup, schema, API contracts, CI, merging and reviewing other agents' PRs | M0, then integration |
| 2 | **Data Engineer** | `/data` ETL, Wikidata and Transfermarkt import, alias table, popularity prior | M1, M4 prior |
| 3 | **Question Designer** | Prompt generators, the valid answer set for each prompt, a 60-day prompt bank, difficulty balance | M2 prompts |
| 4 | **Backend / Game Logic** | `matching.ts`, `scoring.ts`, submission API, server timer, daily scheduler, recompute job | M2 matching, M3, M4 |
| 5 | **Frontend / UX** | Play screen, timer, results, share card, mobile layout, animations | M3, M5 |

Add a 6th agent for **QA and testing** (Playwright end-to-end tests, matching test suite) once M3 lands. In M6, bring back the Backend and Frontend agents for Party mode instead of adding new ones.

### Order of work (what can run in parallel)
```
Phase 1  Architect: M0 skeleton + schema           (alone, ~1 session)
Phase 2  Data ─┐
         Questions ─┤ in parallel, each on its own git branch / worktree
         Backend ─┤
         Frontend ┘ (builds against mocked API until Backend lands)
Phase 3  Architect integrates → QA agent → launch
```
Each agent works on its own branch (`feat/data-etl`, `feat/matching`, …) in a separate git worktree. The Architect reviews and merges each branch into `main`.

---

## 6. Risks

- **Data licensing:** check the license of each dataset before launch, and don't scrape sites whose terms forbid it. Wikidata (CC0) and openfootball are the safest sources.
- **Alias quality:** this is the biggest risk to the player experience. Mitigate it with the review loop for rejected answers.
- **Players and transfers change:** freeze answer sets when a prompt is published, and phrase prompts with dates ("as of 2025/26").
- **Cheating by looking up answers:** we accept that some players will. The 20-second timer limits it.
