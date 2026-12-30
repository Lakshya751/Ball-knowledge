# Deploying (Vercel + Supabase)

The in-memory backend (`DATA_BACKEND=memory`) is only for local development. Serverless instances
don't share memory, so production must use Postgres (`DATA_BACKEND=postgres`).

## 1. Create the Supabase project

1. Create a project at <https://supabase.com> and pick a region close to your Vercel region.
2. Under **Project Settings → API**, copy the **Project URL** (`SUPABASE_URL`) and the
   **service_role** key (`SUPABASE_SERVICE_ROLE_KEY`). The service-role key bypasses RLS. Use it only
   on the server and never in a `NEXT_PUBLIC_*` variable.

## 2. Run the migrations

Apply every file in `supabase/migrations/` in order (`0001_init.sql`, then
`0002_live_counts_and_finalize.sql`, and so on). Use either:

- **Supabase CLI:** `supabase link --project-ref <ref>` and then `supabase db push`, or
- **SQL editor:** paste each file in order and run it.

`0001` enables `pg_trgm` and turns on RLS for every table. `0002` adds the `answer_tallies` live
counters, which a trigger on `submissions` keeps up to date, along with the `refresh_answer_counts()`
and `finalize_day()` functions. Only the service role can execute those two functions.

## 3. Load the seed data

```bash
cp .env.example .env.local      # then fill in SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
npm run db:seed -- --dry-run    # validate and count rows without writing
npm run db:seed                 # upsert in batches of 1000
```

You can safely run `db:seed` more than once. It upserts every table on its natural key and computes
`normalized_name` and `normalized_alias` with `lib/normalize.ts`. It never deletes rows that were
removed from the seed. Schedule rows dated today or later (UTC) are replaced, while past dates are
only filled in. Run it again whenever `data/seed/*.json` changes.

## 4. Configure Vercel

Set these variables in **Project → Settings → Environment Variables** for Production (and Preview if
you use it):

| Variable | Value |
|---|---|
| `DATA_BACKEND` | `postgres` |
| `SUPABASE_URL` | the Project URL from step 1 |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key from step 1 |
| `CRON_SECRET` | a long random string, e.g. `openssl rand -hex 32` |

## 5. End-of-day cron

`GET /api/cron/recompute` finalizes the previous UTC day. It refreshes `answer_counts`, rewrites the
points and tier of every correct submission from the final counts, recomputes play totals, and
closes any unfinished plays. It requires `Authorization: Bearer $CRON_SECRET`, which Vercel Cron
sends automatically when `CRON_SECRET` is set. Schedule it a few minutes after midnight UTC in
`vercel.json` (the lead maintains that file):

```json
{ "crons": [{ "path": "/api/cron/recompute", "schedule": "5 0 * * *" }] }
```

To re-run a past day by hand, call it again; the job is idempotent:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "https://<app>/api/cron/recompute?date=2027-01-01"
```

## 6. Smoke test

```bash
curl -i -c jar https://<app>/api/daily                       # 200 and Set-Cookie: bk_device
curl -b jar -H 'content-type: application/json' \
  -d '{"playId":"<id>","promptId":"<prompt>","input":"figo"}' https://<app>/api/answer
```
