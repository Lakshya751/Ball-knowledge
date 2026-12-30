# Seed data format

The app's in-memory backend (`DATA_BACKEND=memory`, the default) loads exactly five files from
`data/seed/`. The Data Engineer and Question Designer agents produce these files; the Postgres loader
maps them 1:1 onto the tables in `supabase/migrations/0001_init.sql`.

Every file is a UTF-8 JSON **array** of objects using camelCase keys. `npm test` runs
`tests/seed.test.ts`, which checks referential integrity. Keep it green.

| File | Owner | Table |
|---|---|---|
| `entities.json` | Data Engineer | `entities` |
| `aliases.json` | Data Engineer | `aliases` |
| `prompts.json` | Question Designer | `prompts` |
| `prompt_answers.json` | Question Designer | `prompt_answers` |
| `schedule.json` | Question Designer | `daily_schedule` |

## IDs

IDs are stable, human-readable slugs, and never reused.
- Entities: `<kind>:<slug>`, e.g. `player:luis-figo`, `club:fc-barcelona`, `country:brazil`,
  `competition:uefa-champions-league`, `manager:pep-guardiola`. The slug is lowercase ASCII
  `[a-z0-9-]`. If two entities share a slug, add a disambiguator (`player:ronaldo-nazario`).
- Prompts: lowercase slug, e.g. `barcelona-and-real-madrid`.

## `entities.json`
```json
{ "id": "player:luis-figo", "kind": "player", "canonicalName": "Luís Figo", "wikidataId": "Q…", "popularity": 3200 }
```
| field | type | notes |
|---|---|---|
| `id` | string | required, unique |
| `kind` | `"player" \| "club" \| "country" \| "competition" \| "manager"` | required |
| `canonicalName` | string | required. The display name, with accents (shown to players) |
| `wikidataId` | string \| null | optional. Include it when known (`"Q…"`); unique if present |
| `popularity` | number ≥ 0 | optional (default 0). Raw popularity signal, e.g. Wikipedia page views over the last 12 months. Used for the cold-start prior, so a higher number means a more obvious answer |

`normalizedName` is **not** stored in the JSON. Loaders compute it with the normalization below.

## `aliases.json`
```json
{ "entityId": "player:ronaldo-nazario", "alias": "R9" }
```
Other names a player might type for the entity: surnames, nicknames, native spellings, former names
(`West Germany` → `country:germany`). Don't repeat the canonical name. Two aliases are duplicates if
they have the same `(entityId, normalize(alias))`. The same alias may point to several entities
(`Ronaldo`). The matcher resolves that ambiguity within each prompt's answer set.

## `prompts.json`
```json
{ "id": "barcelona-and-real-madrid", "text": "Name a player who played for both Barcelona and Real Madrid", "category": "club-overlap", "difficulty": 2, "createdAt": "2026-12-30T00:00:00Z" }
```
`difficulty` is an integer from 1 (easy) to 5 (hard). `category` is a free-form slug. `createdAt`
(ISO) is optional. Use dated phrasing ("as of 2025/26") when an answer set could change.

## `prompt_answers.json`
```json
{ "promptId": "barcelona-and-real-madrid", "entityId": "player:luis-figo", "priorWeight": 1 }
```
This is the full, frozen set of valid answers for each prompt. Every prompt must have at least one
answer, and each `(promptId, entityId)` pair appears once. `priorWeight` (optional, default 1, ≥ 0)
scales the entity's popularity for this prompt's prior, e.g. it can weight a player by appearances
for the clubs in question.

## `schedule.json`
```json
{ "date": "2027-01-01", "position": 1, "promptId": "barcelona-and-real-madrid" }
```
`date` is a UTC `YYYY-MM-DD` date. `position` is 1–7. Each `(date, position)` and
`(date, promptId)` is unique. A full day has 7 entries. In memory mode, if today has no schedule, the
**earliest** scheduled date is reused (set `MEMORY_SCHEDULE_FALLBACK=false` to disable this).

## Normalization (must match `lib/normalize.ts`)

1. Unicode NFKD, then remove combining marks (`\p{M}`).
2. Map `ß→ss, ø/Ø→o, æ/Æ→ae, œ/Œ→oe, ł/Ł→l, đ/Đ→d, ı→i, þ/Þ→th`.
3. Lowercase.
4. Replace each run of characters outside `[a-z0-9]` with a single space.
5. Trim.

Examples: `Mbappé → mbappe`, `Eto'o → eto o`, `Ødegaard → odegaard`, `Real Madrid C.F. → real madrid c f`.

Python equivalent for the ETL:
```python
import re, unicodedata
FOLDS = str.maketrans({"ß": "ss", "ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "œ": "oe", "Œ": "oe",
                       "ł": "l", "Ł": "l", "đ": "d", "Đ": "d", "ı": "i", "þ": "th", "Þ": "th"})
def normalize(s: str) -> str:
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))
    s = s.translate(FOLDS).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()
```
