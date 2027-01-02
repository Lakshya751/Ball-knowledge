import { describe, expect, it } from "vitest";
import { loadSeed, MemoryRepository } from "@/lib/repo/memory";
import { createRepository, dataBackend } from "@/lib/repo";

const newRepo = (scheduleFallback = true) => new MemoryRepository(loadSeed(), { scheduleFallback });

describe("MemoryRepository", () => {
  it("loads entities with normalized names and aliases", async () => {
    const repo = newRepo();
    const figo = await repo.getEntity("player:luis-figo");
    expect(figo?.normalizedName).toBe("luis figo");
    const aliases = await repo.getAliases(["player:ronaldo-nazario"]);
    expect(aliases.map((a) => a.normalizedAlias)).toContain("r9");
  });

  it("returns the answer set for a prompt", async () => {
    const answers = await newRepo().getPromptAnswers("world-cup-winners");
    expect(answers).toHaveLength(8);
  });

  it("falls back to the earliest seeded schedule for unscheduled dates", async () => {
    const schedule = await newRepo().getSchedule("2030-05-05");
    expect(schedule.length).toBeGreaterThan(0);
    expect(schedule.every((s) => s.date === "2030-05-05")).toBe(true);
    expect(await newRepo(false).getSchedule("2030-05-05")).toEqual([]);
  });

  it("one play per device per day; prompt start is idempotent", async () => {
    const repo = newRepo();
    const a = await repo.getOrCreatePlay("dev1", "2027-01-01");
    const b = await repo.getOrCreatePlay("dev1", "2027-01-01");
    expect(a.id).toBe(b.id);
    const t1 = await repo.startPrompt(a.id, "world-cup-winners", "2027-01-01T00:00:00.000Z");
    const t2 = await repo.startPrompt(a.id, "world-cup-winners");
    expect(t2).toBe(t1);
  });

  it("records submissions, counts correct answers, rejects a second correct answer", async () => {
    const repo = newRepo();
    const play = await repo.getOrCreatePlay("dev2", "2027-01-01");
    const base = { playId: play.id, promptId: "world-cup-winners", msElapsed: 1000 };
    await repo.addSubmission({ ...base, rawInput: "narnia", entityId: null, isCorrect: false, points: 0, tier: null });
    await repo.addSubmission({ ...base, rawInput: "brasil", entityId: "country:brazil", isCorrect: true, points: 10, tier: "tap-in" });
    await expect(
      repo.addSubmission({ ...base, rawInput: "spain", entityId: "country:spain", isCorrect: true, points: 90, tier: "worldie" }),
    ).rejects.toThrow();
    expect(await repo.getAnswerCounts("world-cup-winners")).toEqual([
      { promptId: "world-cup-winners", entityId: "country:brazil", count: 1 },
    ]);
    const finished = await repo.finishPlay(play.id, 10);
    expect(finished.finishedAt).not.toBeNull();
  });
});

describe("repository factory", () => {
  it("defaults to memory and validates DATA_BACKEND", () => {
    expect(dataBackend({} as NodeJS.ProcessEnv)).toBe("memory");
    expect(() => dataBackend({ DATA_BACKEND: "mongo" } as unknown as NodeJS.ProcessEnv)).toThrow();
    expect(() => createRepository({ DATA_BACKEND: "postgres" } as unknown as NodeJS.ProcessEnv)).toThrow(/SUPABASE_URL/);
  });
});

describe("practice rotation (local test replays)", () => {
  it("serves the next seeded day even when today is a real scheduled day", async () => {
    const repo = newRepo();
    const ids = async (d: string) => (await repo.getSchedule(d)).map((s) => s.promptId);
    const day1 = await ids("2027-01-01");
    const day2 = (await newRepo().getSchedule("2027-01-02")).map((s) => s.promptId);
    expect(day1).toHaveLength(7);
    repo.advancePracticeRound();
    const replay = await repo.getSchedule("2027-01-01");
    expect(replay.map((s) => s.promptId)).toEqual(day2);
    expect(replay.every((s) => s.date === "2027-01-01")).toBe(true);
  });
});
