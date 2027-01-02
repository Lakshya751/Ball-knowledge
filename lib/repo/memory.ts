/**
 * In-memory GameRepository. OWNER: Architect.
 *
 * Loads reference data from data/seed/*.json (format: docs/DATA_FORMAT.md)
 * and keeps plays/submissions in process memory, so the whole app runs
 * locally with no database or credentials. State resets on server restart.
 *
 * Dev convenience: if no schedule exists for the requested date, the
 * schedule of the EARLIEST seeded date is reused (re-dated), so `npm run dev`
 * always has a daily to play. Disable with MEMORY_SCHEDULE_FALLBACK=false.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { normalize } from "../normalize";
import type {
  Alias,
  AnswerCount,
  Entity,
  EntityKind,
  IsoDate,
  Play,
  Prompt,
  PromptAnswer,
  ScheduleEntry,
  Submission,
} from "../types";
import type { GameRepository, NewSubmission } from "./types";

// ---------------------------------------------------------------------------
// Seed file shapes (see docs/DATA_FORMAT.md)
// ---------------------------------------------------------------------------
export interface SeedEntity {
  id: string;
  kind: EntityKind;
  canonicalName: string;
  wikidataId?: string | null;
  popularity?: number;
}
export interface SeedAlias {
  entityId: string;
  alias: string;
}
export interface SeedPrompt {
  id: string;
  text: string;
  category: string;
  difficulty: Prompt["difficulty"];
  createdAt?: string;
}
export interface SeedPromptAnswer {
  promptId: string;
  entityId: string;
  priorWeight?: number;
}
export type SeedScheduleEntry = ScheduleEntry;

export interface SeedData {
  entities: SeedEntity[];
  aliases: SeedAlias[];
  prompts: SeedPrompt[];
  promptAnswers: SeedPromptAnswer[];
  schedule: SeedScheduleEntry[];
}

export const DEFAULT_SEED_DIR = path.join(process.cwd(), "data", "seed");

function readJson<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(path.join(dir, file), "utf8")) as T;
}

export function loadSeed(dir: string = DEFAULT_SEED_DIR): SeedData {
  return {
    entities: readJson(dir, "entities.json"),
    aliases: readJson(dir, "aliases.json"),
    prompts: readJson(dir, "prompts.json"),
    promptAnswers: readJson(dir, "prompt_answers.json"),
    schedule: readJson(dir, "schedule.json"),
  };
}

export interface MemoryRepositoryOptions {
  scheduleFallback?: boolean;
}

export class MemoryRepository implements GameRepository {
  private entities = new Map<string, Entity>();
  private aliasesByEntity = new Map<string, Alias[]>();
  private prompts = new Map<string, Prompt>();
  private answersByPrompt = new Map<string, PromptAnswer[]>();
  private schedule: ScheduleEntry[];
  private scheduleFallback: boolean;

  private plays = new Map<string, Play>();
  private promptStarts = new Map<string, string>();
  private submissions: Submission[] = [];

  constructor(seed: SeedData, options: MemoryRepositoryOptions = {}) {
    this.scheduleFallback = options.scheduleFallback ?? true;
    for (const e of seed.entities) {
      this.entities.set(e.id, {
        id: e.id,
        kind: e.kind,
        canonicalName: e.canonicalName,
        normalizedName: normalize(e.canonicalName),
        wikidataId: e.wikidataId ?? null,
        popularity: e.popularity ?? 0,
      });
    }
    for (const a of seed.aliases) {
      const list = this.aliasesByEntity.get(a.entityId) ?? [];
      list.push({ entityId: a.entityId, alias: a.alias, normalizedAlias: normalize(a.alias) });
      this.aliasesByEntity.set(a.entityId, list);
    }
    for (const p of seed.prompts) {
      this.prompts.set(p.id, { ...p, createdAt: p.createdAt ?? new Date(0).toISOString() });
    }
    for (const pa of seed.promptAnswers) {
      const list = this.answersByPrompt.get(pa.promptId) ?? [];
      list.push({ promptId: pa.promptId, entityId: pa.entityId, priorWeight: pa.priorWeight ?? 1 });
      this.answersByPrompt.set(pa.promptId, list);
    }
    this.schedule = [...seed.schedule].sort(
      (a, b) => a.date.localeCompare(b.date) || a.position - b.position,
    );
  }

  // --- Reference data -------------------------------------------------------
  async getEntity(id: string) {
    return this.entities.get(id) ?? null;
  }
  async getEntities(ids: readonly string[]) {
    return ids.map((id) => this.entities.get(id)).filter((e): e is Entity => !!e);
  }
  async getAliases(entityIds: readonly string[]) {
    return entityIds.flatMap((id) => this.aliasesByEntity.get(id) ?? []);
  }
  async getPrompt(id: string) {
    return this.prompts.get(id) ?? null;
  }
  async getPromptAnswers(promptId: string) {
    return [...(this.answersByPrompt.get(promptId) ?? [])];
  }
  async getSchedule(date: IsoDate) {
    const exact = this.schedule.filter((s) => s.date === date);
    if (!this.scheduleFallback || this.schedule.length === 0) return exact;
    // A real scheduled day is served as is, unless a local test replay has
    // advanced the practice round (the dev reset is disabled in production).
    if (exact.length > 0 && this.practiceRound === 0) return exact;
    const dates = [...new Set(this.schedule.map((s) => s.date))].sort();
    const start = Math.max(0, dates.indexOf(date));
    const source = dates[(start + this.practiceRound) % dates.length];
    return this.schedule.filter((s) => s.date === source).map((s) => ({ ...s, date }));
  }

  // --- Local testing only (POST /api/dev/reset) -------------------------------
  /** Which seeded day the schedule fallback serves; advanced by the dev reset. */
  private practiceRound = 0;
  /** Serve the next seeded day's prompts on the fallback. Returns the new round. */
  advancePracticeRound(): number {
    this.practiceRound += 1;
    return this.practiceRound;
  }

  // --- Optional capabilities (additive; see lib/game/capabilities.ts) --------
  private nameIndex?: Map<string, string[]>;
  /** Ids of all entities whose normalized canonical name or alias equals `normalized`. */
  async findEntityIdsByName(normalized: string) {
    if (!this.nameIndex) {
      const index = new Map<string, Set<string>>();
      const add = (key: string, id: string) => {
        if (!index.has(key)) index.set(key, new Set());
        index.get(key)!.add(id);
      };
      for (const e of this.entities.values()) add(e.normalizedName, e.id);
      for (const list of this.aliasesByEntity.values()) {
        for (const a of list) add(a.normalizedAlias, a.entityId);
      }
      this.nameIndex = new Map([...index].map(([k, v]) => [k, [...v]]));
    }
    return [...(this.nameIndex.get(normalized) ?? [])];
  }
  /** The play for (deviceId, date), without creating it. */
  async findPlay(deviceId: string, date: IsoDate) {
    for (const p of this.plays.values()) {
      if (p.deviceId === deviceId && p.date === date) return { ...p };
    }
    return null;
  }

  // --- Plays ----------------------------------------------------------------
  async getOrCreatePlay(deviceId: string, date: IsoDate) {
    for (const p of this.plays.values()) {
      if (p.deviceId === deviceId && p.date === date) return { ...p };
    }
    const play: Play = {
      id: randomUUID(),
      deviceId,
      date,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      totalScore: null,
    };
    this.plays.set(play.id, play);
    return { ...play };
  }
  async getPlay(playId: string) {
    const p = this.plays.get(playId);
    return p ? { ...p } : null;
  }
  async getPlaysForDate(date: IsoDate) {
    return [...this.plays.values()].filter((p) => p.date === date).map((p) => ({ ...p }));
  }
  async finishPlay(playId: string, totalScore: number, finishedAt?: string) {
    const p = this.plays.get(playId);
    if (!p) throw new Error(`Play not found: ${playId}`);
    p.finishedAt ??= finishedAt ?? new Date().toISOString();
    p.totalScore = totalScore;
    return { ...p };
  }

  // --- Timer ----------------------------------------------------------------
  async startPrompt(playId: string, promptId: string, startedAt?: string) {
    const key = `${playId}|${promptId}`;
    const existing = this.promptStarts.get(key);
    if (existing) return existing;
    const at = startedAt ?? new Date().toISOString();
    this.promptStarts.set(key, at);
    return at;
  }
  async getPromptStart(playId: string, promptId: string) {
    return this.promptStarts.get(`${playId}|${promptId}`) ?? null;
  }

  // --- Submissions ------------------------------------------------------------
  async addSubmission(submission: NewSubmission) {
    if (
      submission.isCorrect &&
      this.submissions.some(
        (s) => s.playId === submission.playId && s.promptId === submission.promptId && s.isCorrect,
      )
    ) {
      // Mirrors the partial unique index submissions_one_correct_per_prompt.
      throw new Error("Play already has a correct submission for this prompt");
    }
    const row: Submission = { ...submission, createdAt: new Date().toISOString() };
    this.submissions.push(row);
    return { ...row };
  }
  async getSubmissions(playId: string) {
    return this.submissions.filter((s) => s.playId === playId).map((s) => ({ ...s }));
  }
  async updateSubmissionScore(
    playId: string,
    promptId: string,
    points: number,
    tier: Submission["tier"],
  ) {
    for (const s of this.submissions) {
      if (s.playId === playId && s.promptId === promptId && s.isCorrect) {
        s.points = points;
        s.tier = tier;
      }
    }
  }

  // --- Rarity -----------------------------------------------------------------
  async getAnswerCounts(promptId: string) {
    const counts = new Map<string, number>();
    for (const s of this.submissions) {
      if (s.promptId === promptId && s.isCorrect && s.entityId) {
        counts.set(s.entityId, (counts.get(s.entityId) ?? 0) + 1);
      }
    }
    return [...counts].map<AnswerCount>(([entityId, count]) => ({ promptId, entityId, count }));
  }
}
