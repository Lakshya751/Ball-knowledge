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
- All bodies are JSON. All routes are dynamic (no caching).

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
Errors: `404 no_daily` if nothing is scheduled for today.

## `POST /api/start`

Starts the server-side clock for one prompt. (Added by the Architect to make the server-side timer
enforceable; it is not in the original plan.)

Request — `StartPromptRequest` `{ "playId": "…", "promptId": "…" }`
Response `200` — `StartPromptResponse` `{ "promptId": "…", "startedAt": "ISO", "msRemaining": 20000 }`
Errors: `400 bad_request` (unknown play or a prompt that isn't in that play's daily),
`409 already_finished`.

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

`points` and `tier` are **provisional**: they are recomputed at the end of the day.
Every submission, including wrong ones, is stored (wrong ones feed the alias review loop).
Errors: `400 bad_request`, `409 already_finished`.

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
Idempotent: calling it again returns the same result.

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
`topAnswers` is only included for dates in the past, or when the device has finished that date's
play. Errors: `400 bad_request` (bad date), `404 no_daily`.

## Scoring (reference)

See PLAN.md §1 and `lib/scoring.ts`: `points = round(100 * (1 - share)^2)`; tiers by share:
`> 20%` tap-in, `5–20%` worldie, `1–5%` hidden-gem, `< 1%` ball-knowledge. Below
`PRIOR_BLEND_THRESHOLD` (200) answers, the share is blended with a popularity prior.
