/**
 * Playtest fix batch (server side): resume progress on GET /api/daily and
 * "Did you mean" candidates for ambiguous answers.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { ambiguityCandidates, finishPlay, getDaily, MAX_CANDIDATES, startPrompt, submitAnswer } from "@/lib/game/service";
import { MemoryRepository } from "@/lib/repo/memory";
import { PROMPT_TIME_LIMIT_SECONDS } from "@/lib/types";
import { fixtureSeed, makeRepo } from "./api.fixtures";

const DAY = "2027-01-01";
const T0 = new Date(`${DAY}T10:00:00.000Z`);
const at = (ms: number) => new Date(T0.getTime() + ms);
const DEV = "device-aaaaaaaaaaaaaaaa";
const LIMIT = PROMPT_TIME_LIMIT_SECONDS * 1000;

let repo: MemoryRepository;
beforeEach(() => {
  repo = makeRepo();
});

describe("GET /api/daily progress", () => {
  it("starts with every prompt unstarted", async () => {
    const d = await getDaily(repo, DEV, T0);
    expect(d.progress).toEqual([
      { promptId: "barca-real", position: 1, status: "unstarted", points: 0, tier: null, canonicalName: null, msRemaining: null, attempts: 0 },
      { promptId: "wc-winners", position: 2, status: "unstarted", points: 0, tier: null, canonicalName: null, msRemaining: null, attempts: 0 },
    ]);
  });

  it("reports scored (with points), active (with time left) and missed prompts", async () => {
    const { playId } = await getDaily(repo, DEV, T0);
    await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "Messi" }, T0);
    const hit = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, at(2000));
    await startPrompt(repo, DEV, { playId, promptId: "wc-winners" }, at(5000));

    // Reload during the celebration: prompt 1 is scored, never "active" again.
    const d = await getDaily(repo, DEV, at(6000));
    expect(d.progress![0]).toEqual({
      promptId: "barca-real",
      position: 1,
      status: "scored",
      points: hit.points,
      tier: hit.tier,
      canonicalName: "Luís Figo",
      msRemaining: null,
      attempts: 2,
    });
    expect(d.progress![1]).toMatchObject({ status: "active", msRemaining: LIMIT - 1000, attempts: 0 });

    const later = await getDaily(repo, DEV, at(5000 + LIMIT));
    expect(later.progress![1]).toMatchObject({ status: "missed", msRemaining: null });
    expect(later.progress![0].status).toBe("scored");
  });

  it("marks unscored prompts missed once the play is finished", async () => {
    const { playId } = await getDaily(repo, DEV, T0);
    await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    await finishPlay(repo, DEV, { playId }, at(1000));
    const d = await getDaily(repo, DEV, at(2000));
    expect(d.finished).toBe(true);
    expect(d.progress![0].status).toBe("missed");
    expect(d.progress![1].status).toBe("unstarted");
  });
});

describe("ambiguous answers: Did you mean", () => {
  it("returns in-set candidates for an ambiguous name, and a candidate then scores normally", async () => {
    const seed = fixtureSeed();
    seed.promptAnswers.push({ promptId: "barca-real", entityId: "player:brian-laudrup" });
    const r2 = new MemoryRepository(seed, { scheduleFallback: false });
    const { playId } = await getDaily(r2, DEV, T0);
    const r = await submitAnswer(r2, DEV, { playId, promptId: "barca-real", input: "Laudrup" }, T0);
    expect(r).toEqual({
      correct: false,
      points: 0,
      tier: null,
      msRemaining: LIMIT,
      reason: "ambiguous",
      candidates: ["Michael Laudrup", "Brian Laudrup"],
    });
    const ok = await submitAnswer(r2, DEV, { playId, promptId: "barca-real", input: r.candidates![1] }, at(500));
    expect(ok).toMatchObject({ correct: true, canonicalName: "Brian Laudrup" });
    // Same server rules: the prompt is locked after the first correct answer.
    const again = await submitAnswer(r2, DEV, { playId, promptId: "barca-real", input: r.candidates![0] }, at(900));
    expect(again).toMatchObject({ correct: false, alreadyUsed: true });
  });

  it("never offers entities outside the answer set", () => {
    const inSet = new Set(["a", "b"]);
    const ctx = { matcher: { has: (id: string) => inSet.has(id) } } as Parameters<typeof ambiguityCandidates>[0];
    expect(ambiguityCandidates(ctx, [{ id: "a", canonicalName: "A" }, { id: "b", canonicalName: "B" }])).toEqual(["A", "B"]);
    expect(ambiguityCandidates(ctx, [{ id: "a", canonicalName: "A" }, { id: "x", canonicalName: "Outside" }])).toBeUndefined();
    expect(ambiguityCandidates(ctx, [{ id: "a", canonicalName: "A" }])).toBeUndefined();
  });

  it("caps candidates at 4", () => {
    const ctx = { matcher: { has: () => true } } as unknown as Parameters<typeof ambiguityCandidates>[0];
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `e${i}`, canonicalName: `Name ${i}` }));
    expect(MAX_CANDIDATES).toBe(4);
    expect(ambiguityCandidates(ctx, many)).toEqual(["Name 0", "Name 1", "Name 2", "Name 3"]);
  });

  it("keeps unambiguous rejections free of candidates", async () => {
    const { playId } = await getDaily(repo, DEV, T0);
    const r = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "zzqx" }, T0);
    expect(r.candidates).toBeUndefined();
  });
});
