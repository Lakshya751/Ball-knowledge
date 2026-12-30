/**
 * Load data/seed/*.json into Supabase/Postgres. OWNER: Backend agent.
 *
 *   npm run db:seed                      # reads .env.local if present
 *   npm run db:seed -- --dry-run         # validate + count, write nothing
 *   npm run db:seed -- --dir path/to/seed
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Safe to run repeatedly:
 * every table is upserted on its natural key in batches. Rows removed from the
 * seed are NOT deleted (prompt answers / entities may be referenced by plays).
 *
 * Schedule: dates today-or-later (UTC) are replaced wholesale, so positions can
 * be reshuffled; past dates are only filled in, never rewritten.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { todayUtc } from "../lib/date";
import { normalize } from "../lib/normalize";
import { loadSeed, type SeedData } from "../lib/repo/memory";
import { createServiceClient, postgresConfigFromEnv } from "../lib/repo/postgres";

export const BATCH_SIZE = 1000;

export interface SeedRows {
  entities: Array<Record<string, unknown>>;
  aliases: Array<Record<string, unknown>>;
  prompts: Array<Record<string, unknown>>;
  promptAnswers: Array<Record<string, unknown>>;
  schedule: Array<{ date: string; position: number; prompt_id: string }>;
}

/** Seed JSON -> table rows (snake_case, normalized_* computed, aliases de-duplicated). */
export function toRows(seed: SeedData): SeedRows {
  const entities = seed.entities.map((e) => ({
    id: e.id,
    kind: e.kind,
    canonical_name: e.canonicalName,
    normalized_name: normalize(e.canonicalName),
    wikidata_id: e.wikidataId ?? null,
    popularity: e.popularity ?? 0,
  }));
  const seen = new Set<string>();
  const aliases: SeedRows["aliases"] = [];
  for (const a of seed.aliases) {
    const normalized = normalize(a.alias);
    const key = `${a.entityId}|${normalized}`;
    if (!normalized || seen.has(key)) continue;
    seen.add(key);
    aliases.push({ entity_id: a.entityId, alias: a.alias, normalized_alias: normalized });
  }
  const prompts = seed.prompts.map((p) => ({
    id: p.id,
    text: p.text,
    category: p.category,
    difficulty: p.difficulty,
    ...(p.createdAt ? { created_at: p.createdAt } : {}),
  }));
  const promptAnswers = seed.promptAnswers.map((pa) => ({
    prompt_id: pa.promptId,
    entity_id: pa.entityId,
    prior_weight: pa.priorWeight ?? 1,
  }));
  const schedule = seed.schedule.map((s) => ({ date: s.date, position: s.position, prompt_id: s.promptId }));
  return { entities, aliases, prompts, promptAnswers, schedule };
}

export function batches<T>(rows: readonly T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const dirIdx = args.indexOf("--dir");
  const dir = dirIdx >= 0 ? path.resolve(args[dirIdx + 1]) : path.join(process.cwd(), "data", "seed");

  const envFile = path.join(process.cwd(), ".env.local");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const rows = toRows(loadSeed(dir));
  console.log(
    `seed ${dir}: ${rows.entities.length} entities, ${rows.aliases.length} aliases, ` +
      `${rows.prompts.length} prompts, ${rows.promptAnswers.length} prompt answers, ` +
      `${rows.schedule.length} schedule entries`,
  );
  if (dryRun) return;

  const db = createServiceClient(postgresConfigFromEnv());

  async function upsert(table: string, data: Array<Record<string, unknown>>, onConflict: string) {
    let done = 0;
    for (const batch of batches(data)) {
      const { error } = await db.from(table).upsert(batch, { onConflict, defaultToNull: false });
      if (error) throw new Error(`${table} upsert failed at row ${done}: ${error.message}`);
      done += batch.length;
      process.stdout.write(`\r  ${table}: ${done}/${data.length}`);
    }
    process.stdout.write(`\r  ${table}: ${done}/${data.length}\n`);
  }

  await upsert("entities", rows.entities, "id");
  await upsert("aliases", rows.aliases, "entity_id,normalized_alias");
  await upsert("prompts", rows.prompts, "id");
  await upsert("prompt_answers", rows.promptAnswers, "prompt_id,entity_id");

  const today = todayUtc();
  const future = rows.schedule.filter((s) => s.date >= today);
  const past = rows.schedule.filter((s) => s.date < today);
  const futureDates = [...new Set(future.map((s) => s.date))];
  for (const dates of batches(futureDates, 200)) {
    const { error } = await db.from("daily_schedule").delete().in("date", dates);
    if (error) throw new Error(`daily_schedule delete failed: ${error.message}`);
  }
  for (const batch of batches(future)) {
    const { error } = await db.from("daily_schedule").insert(batch);
    if (error) throw new Error(`daily_schedule insert failed: ${error.message}`);
  }
  for (const batch of batches(past)) {
    const { error } = await db
      .from("daily_schedule")
      .upsert(batch, { onConflict: "date,position", ignoreDuplicates: true });
    if (error) throw new Error(`daily_schedule upsert failed: ${error.message}`);
  }
  console.log(`  daily_schedule: ${future.length} upcoming replaced, ${past.length} past kept/filled`);
  console.log("done");
}

// Run only when executed directly (tests import toRows/batches).
const invoked = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invoked.endsWith(path.join("scripts", "load-seed.ts"))) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
