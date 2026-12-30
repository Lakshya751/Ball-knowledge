-- Ball Knowledge: live answer tallies + end-of-day finalization (Backend agent proposal)
-- Requires 0001_init.sql. Do not edit once merged.
--
-- Why: answer_counts (0001) is a materialized view, refreshed only periodically,
-- but provisional scores need live counts on every answer. answer_tallies is a
-- per-(prompt, entity) counter kept exact by a trigger on submissions: each
-- correct insert does an atomic `insert ... on conflict do update count + 1`.

-- ---------------------------------------------------------------------------
-- Live tallies
-- ---------------------------------------------------------------------------
create table answer_tallies (
  prompt_id text not null references prompts (id) on delete cascade,
  entity_id text not null references entities (id) on delete cascade,
  count     bigint not null default 0 check (count >= 0),
  primary key (prompt_id, entity_id)
);
alter table answer_tallies enable row level security;

create function bump_answer_tally() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_correct and new.entity_id is not null then
      insert into answer_tallies (prompt_id, entity_id, count)
      values (new.prompt_id, new.entity_id, 1)
      on conflict (prompt_id, entity_id) do update set count = answer_tallies.count + 1;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.is_correct and old.entity_id is not null then
      update answer_tallies
         set count = greatest(count - 1, 0)
       where prompt_id = old.prompt_id and entity_id = old.entity_id;
    end if;
    return old;
  end if;
  return null;
end;
$$;

create trigger submissions_answer_tally
  after insert or delete on submissions
  for each row execute function bump_answer_tally();

-- Backfill from any existing submissions.
insert into answer_tallies (prompt_id, entity_id, count)
  select prompt_id, entity_id, count(*)
    from submissions
   where is_correct and entity_id is not null
   group by prompt_id, entity_id
on conflict (prompt_id, entity_id) do update set count = excluded.count;

-- ---------------------------------------------------------------------------
-- End-of-day job helpers (called by the server with the service-role key)
-- ---------------------------------------------------------------------------

-- Refresh the analytics materialized view from 0001.
create function refresh_answer_counts() returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  refresh materialized view concurrently answer_counts;
end;
$$;

-- Write final points/tier for every correct submission of p_date, recompute
-- every play's total and close unfinished plays. p_scores is a JSON array of
-- { "promptId", "entityId", "points", "tier" }. Returns the number of plays.
create function finalize_day(p_date date, p_scores jsonb, p_finished_at timestamptz)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update submissions s
     set points = x.points, tier = x.tier
    from plays p,
         jsonb_to_recordset(p_scores) as x("promptId" text, "entityId" text, points integer, tier rarity_tier)
   where s.play_id = p.id
     and p.date = p_date
     and s.is_correct
     and s.prompt_id = x."promptId"
     and s.entity_id = x."entityId";

  update plays p
     set total_score = coalesce(
           (select sum(s.points) from submissions s where s.play_id = p.id and s.is_correct), 0),
         finished_at = coalesce(p.finished_at, p_finished_at)
   where p.date = p_date;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Functions are executable by PUBLIC by default: lock them to the service role.
revoke execute on function refresh_answer_counts() from public, anon, authenticated;
revoke execute on function finalize_day(date, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function bump_answer_tally() from public, anon, authenticated;
grant execute on function refresh_answer_counts() to service_role;
grant execute on function finalize_day(date, jsonb, timestamptz) to service_role;
