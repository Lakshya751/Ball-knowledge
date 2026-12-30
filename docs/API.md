# API contract

All types live in [`lib/types.ts`](../lib/types.ts) (owned by the Architect). Route handlers live in
`app/api/**` (owned by the Backend agent). The Frontend agent builds against this contract and may
mock it until the real routes land.

## Principles

- **The server is authoritative** for the timer, answer checking and scoring.
- **Answer sets never reach the client.** No endpoint returns `prompt_answers`, aliases, or any list
  of valid answers for an unfinished prompt. (Popular answers may be revealed on results only after
  the play is finished.)
- **Anonymous identity:** a device id in an httpOnly cookie `bk_device` (`lib/device.ts`), set by
  `GET /api/daily` if missing. One play per device per UTC day.
- **Dates** are UTC `YYYY-MM-DD`. The daily resets at midnight UTC (`lib/date.ts`).
- **Errors** use HTTP status codes plus an `ApiError` body: `{ error: string, code: ... }`.
- All bodies are JSON. All routes are dynamic (no caching; responses carry `Cache-Control: no-store`).
- `POST` routes require the `bk_device` cookie of the device that owns `playId`. A missing or
  mismatched cookie is treated like an unknown play (`400 bad_request`).

## Timer model

Each prompt has `timeLimitSeconds` (20). The clock for a prompt starts when the client calls
`POST /api/start` for it (idempotent: calling again returns the original start). The server rejects
answers that arrive after `startedAt + timeLimit + TIMER_GRACE_MS` and reports `msRemaining` on every
answer. A wrong answer does not end the prompt; the first correct answer does. Answering a prompt
that was never started starts its clock implicitly.

---

## `GET /api/daily`

Returns today's prompts and the device's play (creating both the device cookie and the play if
needed).

Response `200` — `DailyResponse`
```json
{
  "date": "2027-01-01",
  "playId": "0b5c…",
  "finished": false,
  "prompts": [
    { "id": "barcelona-and-real-madrid", "text": "Name a player who played for both Barcelona and Real Madrid", "position": 1, "timeLimitSeconds": 20 }
  ]
}
```
`progress` (additive, optional) gives this play's state per prompt so a reloaded client resumes
exactly (`PromptProgress` in `lib/types.ts`):
```json
"progress": [
  { "promptId": "…", "position": 1, "status": "scored", "points": 40, "tier": "header",
    "canonicalName": "Brazil", "msRemaining": null, "attempts": 2 },
  { "promptId": "…", "position": 2, "status": "active", "points": 0, "tier": null,
    "canonicalName": null, "msRemaining": 12450, "attempts": 1 },
  { "promptId": "…", "position": 3, "status": "unstarted", "points": 0, "tier": null,
    "canonicalName": null, "msRemaining": null, "attempts": 0 }
]
```
`status`: `unstarted` (clock never started), `active` (clock running), `scored` (a correct answer is
locked in: never replay it), `missed` (clock ran out or the attempt cap was hit). `points`/`tier` are
the provisional values stored with the correct answer.

Errors: `404 no_daily` if nothing is scheduled for today.

## `POST /api/start`

Starts the server-side clock for one prompt. (Added by the Architect to make the server-side timer
enforceable; it is not in the original plan.)

Request — `StartPromptRequest` `{ "playId": "…", "promptId": "…" }`
Response `200` — `StartPromptResponse` `{ "promptId": "…", "startedAt": "ISO", "msRemaining": 20000 }`
Errors: `400 bad_request` (unknown play or a prompt that isn't in that play's daily),
`409 already_finished` (play finished, or the play's UTC day is over and this prompt was never
started).

## `POST /api/answer`

Request — `AnswerRequest`
```json
{ "playId": "0b5c…", "promptId": "barcelona-and-real-madrid", "input": "figo" }
```
Response `200` — `AnswerResponse`
```json
{ "correct": true, "canonicalName": "Luís Figo", "points": 34, "tier": "tap-in", "msRemaining": 12450 }
```
- Wrong answer: `{ "correct": false, "points": 0, "tier": null, "msRemaining": 9000 }`
- Prompt already scored by this play: `{ "correct": false, "alreadyUsed": true, "points": 0, "tier": null, … }`
- Too late: `{ "correct": false, "timedOut": true, "points": 0, "tier": null, "msRemaining": 0 }`
- Rejected answers carry an optional `reason` (additive field, `AnswerRejectReason`):
  - `"ambiguous"`: the input matches several valid answers equally well ("Laudrup" when both
    brothers are valid). Ask the player to be more specific. The candidates are never revealed.
  - `"not-in-answer-set"`: a known football name, but not a valid answer for this prompt.
  - `"unrecognized"`: nothing we know.

  `reason` is absent on correct, `alreadyUsed` and `timedOut` responses.
- With `reason: "ambiguous"`, the response may include `candidates` (additive, optional): up to 4
  canonical names the input could mean, most popular first. They are included only when every
  candidate is in this prompt's answer set (so nothing outside it leaks). Submitting one is an
  ordinary guess under the same rules (timer, attempt cap, first correct answer locks the prompt).
  ```json
  { "correct": false, "points": 0, "tier": null, "msRemaining": 15200, "reason": "ambiguous",
    "candidates": ["Cristiano Ronaldo", "Ronaldo Nazário"] }
  ```

`points` and `tier` are **provisional**: they are recomputed at the end of the day.
Every submission, including wrong ones, is stored (wrong ones feed the alias review loop).
Errors: `400 bad_request` (also: empty `input`, or longer than 100 characters after trimming),
`409 already_finished`, `429 rate_limited` (more than 30 submissions for one prompt in one play;
a brute-force guard, a normal player never hits it).

## `POST /api/finish`

Request — `FinishRequest` `{ "playId": "…" }`
Response `200` — `PlayResult`
```json
{
  "playId": "0b5c…",
  "date": "2027-01-01",
  "totalScore": 412,
  "final": false,
  "results": [
    { "promptId": "…", "position": 1, "text": "…", "correct": true, "canonicalName": "Luís Figo", "points": 34, "tier": "tap-in", "share": 0.41 }
  ]
}
```
Idempotent: calling it again returns the same result (points are re-derived from the latest answer
counts each time, so they can drift slightly until the day is final). `share` is the share used for
scoring, i.e. the prior-blended share while a prompt has fewer than 200 answers.

## `GET /api/results/:date`

Final (or still provisional) results for a date, for the calling device.

Response `200` — `DailyResultsResponse`
```json
{
  "date": "2027-01-01",
  "final": true,
  "play": { "...": "PlayResult or null" },
  "prompts": [
    { "promptId": "…", "position": 1, "text": "…", "totalAnswers": 5321,
      "topAnswers": [ { "canonicalName": "Luís Figo", "share": 0.41, "tier": "tap-in" } ] }
  ]
}
```
`topAnswers` is only non-empty for dates in the past, or when the device has finished that date's
play; otherwise it is `[]`. It lists at most 10 answers that were actually given (never unanswered
valid answers). `final` is true once the UTC day is over. Errors: `400 bad_request` (bad date, or a
date in the future), `404 no_daily`.

## `GET /api/reveal/:date/:promptId`

Every accepted answer for one prompt of `date`, with its tier, points, share and
real-player count (`RevealResponse` in `lib/types.ts`), sorted rarest first.

- **Only after the play is over.** Served if this device has finished its play for
  `date`, or if `date` is before today (UTC). Otherwise `403 not_revealed`.
  Answer sets must never reach a client that can still play that prompt.
- `404 not_found` if `promptId` isn't scheduled on `date`. `400 bad_request` for a malformed or future date.
- `yourEntityId` is the entity this device scored with on the prompt (null if it missed).
- Points and tiers use the same scorer as `/api/results` (live blend, or final after recompute).

## `GET /api/cron/recompute` (server-to-server)

End-of-day job for Vercel Cron. Requires `Authorization: Bearer $CRON_SECRET` (`401 unauthorized`
otherwise, including when `CRON_SECRET` is unset). Finalizes the previous UTC day by default, or
`?date=YYYY-MM-DD` (must be in the past; idempotent): refreshes answer counts, rewrites every correct
submission's points/tier from the final counts, recomputes play totals, and closes unfinished plays.
Response `200` `{ "date": "…", "prompts": 7, "scoredAnswers": 812, "plays": 5321 }`.

## Scoring (reference)

See PLAN.md §1 and `lib/scoring.ts`. There are five tiers with fixed points (10/40/65/85/100), assigned by **rank**: answers are sorted most common first, and the midpoint of each answer's cumulative share picks the tier: ≤50% tap-in, ≤75% header, ≤88% worldie ("Screamer"), ≤97% hidden-gem ("Top Bin"), otherwise ball-knowledge (`RANK_BANDS`). `share` in responses is still the answer's own blended share. Below `PRIOR_BLEND_THRESHOLD` (200) answers, the share is
blended with a popularity prior: `share = a * count/total + (1 - a) * priorShare` with
`a = min(1, total / 200)` and `priorShare = (popularity * priorWeight)^1.5 / sum over the answer set`.
