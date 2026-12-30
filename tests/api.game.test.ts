import { beforeEach, describe, expect, it } from "vitest";
import { GameError } from "@/lib/game/errors";
import {
  finishPlay,
  getDaily,
  getResults,
  MAX_ATTEMPTS_PER_PROMPT,
  previousUtcDate,
  recomputeDay,
  startPrompt,
  submitAnswer,
} from "@/lib/game/service";
import { MemoryRepository } from "@/lib/repo/memory";
import { PROMPT_TIME_LIMIT_SECONDS, TIMER_GRACE_MS } from "@/lib/types";
import { fixtureSeed, makeRepo } from "./api.fixtures";

const DAY = "2027-01-01";
const T0 = new Date(`${DAY}T10:00:00.000Z`);
const at = (ms: number) => new Date(T0.getTime() + ms);
const DEV = "device-aaaaaaaaaaaaaaaa";
const OTHER = "device-bbbbbbbbbbbbbbbb";

async function expectError(p: Promise<unknown>, status: number, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GameError);
  expect(err).toMatchObject({ status, code });
}

let repo: MemoryRepository;
beforeEach(() => {
  repo = makeRepo();
});

async function newPlay(device = DEV, now = T0) {
  return getDaily(repo, device, now);
}

describe("getDaily", () => {
  it("returns today's prompts without answers and creates one play per device", async () => {
    const d = await newPlay();
    expect(d.date).toBe(DAY);
    expect(d.finished).toBe(false);
    expect(d.prompts).toEqual([
      { id: "barca-real", text: expect.any(String), position: 1, timeLimitSeconds: PROMPT_TIME_LIMIT_SECONDS },
      { id: "wc-winners", text: expect.any(String), position: 2, timeLimitSeconds: PROMPT_TIME_LIMIT_SECONDS },
    ]);
    expect(JSON.stringify(d)).not.toMatch(/figo|brazil|player:|country:/i);
    const again = await newPlay();
    expect(again.playId).toBe(d.playId);
    expect((await newPlay(OTHER)).playId).not.toBe(d.playId);
  });

  it("404s when nothing is scheduled", async () => {
    await expectError(getDaily(repo, DEV, new Date("2030-01-01T00:00:00Z")), 404, "no_daily");
  });
});

describe("startPrompt", () => {
  it("is idempotent and reports the remaining time", async () => {
    const { playId } = await newPlay();
    const a = await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    expect(a.msRemaining).toBe(20000);
    const b = await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, at(5000));
    expect(b.startedAt).toBe(a.startedAt);
    expect(b.msRemaining).toBe(15000);
    const c = await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, at(60000));
    expect(c.msRemaining).toBe(0);
  });

  it("rejects unknown plays, other devices' plays and foreign prompts", async () => {
    const { playId } = await newPlay();
    await expectError(startPrompt(repo, DEV, { playId: "nope", promptId: "barca-real" }, T0), 400, "bad_request");
    await expectError(startPrompt(repo, OTHER, { playId, promptId: "barca-real" }, T0), 400, "bad_request");
    await expectError(startPrompt(repo, null, { playId, promptId: "barca-real" }, T0), 400, "bad_request");
    await expectError(startPrompt(repo, DEV, { playId, promptId: "nope" }, T0), 400, "bad_request");
  });

  it("rejects starting a new prompt once the play's day is over", async () => {
    const { playId } = await newPlay();
    await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    const tomorrow = new Date("2027-01-02T00:00:05Z");
    await expectError(startPrompt(repo, DEV, { playId, promptId: "wc-winners" }, tomorrow), 409, "already_finished");
    // Already-started prompt still reports (no new clock).
    expect((await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, tomorrow)).msRemaining).toBe(0);
  });
});

describe("submitAnswer", () => {
  it("accepts a correct answer with provisional rarity points", async () => {
    const { playId } = await newPlay();
    await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    const r = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, at(3000));
    expect(r).toMatchObject({ correct: true, canonicalName: "Luís Figo", msRemaining: 17000 });
    expect(r.points).toBeGreaterThan(0);
    expect(r.tier).not.toBeNull();
    const subs = await repo.getSubmissions(playId);
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ entityId: "player:luis-figo", isCorrect: true, msElapsed: 3000, rawInput: "figo" });
  });

  it("starts the clock implicitly", async () => {
    const { playId } = await newPlay();
    const r = await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Brasil" }, T0);
    expect(r).toMatchObject({ correct: true, canonicalName: "Brazil", msRemaining: 20000 });
    expect(await repo.getPromptStart(playId, "wc-winners")).toBe(T0.toISOString());
  });

  it("wrong answers keep the clock running and are stored with a reason", async () => {
    const { playId } = await newPlay();
    await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    const unknown = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "zzzz qqq" }, at(1000));
    expect(unknown).toEqual({ correct: false, points: 0, tier: null, msRemaining: 19000, reason: "unrecognized" });
    const wrong = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "Harry Kane" }, at(2000));
    expect(wrong).toMatchObject({ correct: false, reason: "not-in-answer-set" });
    expect(wrong).not.toHaveProperty("canonicalName");
    const ok = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "Hagi" }, at(3000));
    expect(ok.correct).toBe(true);
    const subs = await repo.getSubmissions(playId);
    expect(subs.map((s) => [s.isCorrect, s.entityId])).toEqual([
      [false, null],
      [false, "player:harry-kane"],
      [true, "player:gheorghe-hagi"],
    ]);
  });

  it("does not fuzzy-match a different real player onto an answer", async () => {
    const { playId } = await newPlay();
    const r = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "Douglas Costa" }, T0);
    expect(r).toMatchObject({ correct: false, reason: "not-in-answer-set" });
    // ... while the bare surname resolves within the answer set.
    const ok = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "Costa" }, at(1000));
    expect(ok).toMatchObject({ correct: true, canonicalName: "Diego Costa" });
  });

  it("reports ambiguity with in-set candidates only", async () => {
    // Put a second "Laudrup" into the answer set.
    const seed = fixtureSeed();
    seed.promptAnswers.push({ promptId: "barca-real", entityId: "player:brian-laudrup" });
    const r2 = new MemoryRepository(seed, { scheduleFallback: false });
    const { playId } = await getDaily(r2, DEV, T0);
    const r = await submitAnswer(r2, DEV, { playId, promptId: "barca-real", input: "Laudrup" }, T0);
    expect(r).toEqual({
      correct: false,
      points: 0,
      tier: null,
      msRemaining: 20000,
      reason: "ambiguous",
      candidates: ["Michael Laudrup", "Brian Laudrup"],
    });
    const ok = await submitAnswer(r2, DEV, { playId, promptId: "barca-real", input: "Michael Laudrup" }, at(500));
    expect(ok.correct).toBe(true);
  });

  it("accepts within the grace window and times out after it", async () => {
    const { playId } = await newPlay();
    await startPrompt(repo, DEV, { playId, promptId: "barca-real" }, T0);
    await startPrompt(repo, DEV, { playId, promptId: "wc-winners" }, T0);
    const limit = PROMPT_TIME_LIMIT_SECONDS * 1000;
    const late = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, at(limit + TIMER_GRACE_MS));
    expect(late).toMatchObject({ correct: true, msRemaining: 0 });
    const tooLate = await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Brazil" }, at(limit + TIMER_GRACE_MS + 1));
    expect(tooLate).toEqual({ correct: false, timedOut: true, points: 0, tier: null, msRemaining: 0 });
    const subs = await repo.getSubmissions(playId);
    expect(subs.find((s) => s.promptId === "wc-winners")).toMatchObject({ isCorrect: false, entityId: null });
  });

  it("rejects further answers once a prompt is scored", async () => {
    const { playId } = await newPlay();
    await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, T0);
    const dup = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "hagi" }, at(1000));
    expect(dup).toEqual({ correct: false, alreadyUsed: true, points: 0, tier: null, msRemaining: 19000 });
    const same = await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, at(2000));
    expect(same.alreadyUsed).toBe(true);
    expect((await repo.getSubmissions(playId)).filter((s) => s.isCorrect)).toHaveLength(1);
  });

  it("handles a concurrent double-submit of a correct answer", async () => {
    const { playId } = await newPlay();
    const [a, b] = await Promise.all([
      submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, T0),
      submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "hagi" }, T0),
    ]);
    expect([a.correct, b.correct].filter(Boolean)).toHaveLength(1);
    expect([a.alreadyUsed, b.alreadyUsed].filter(Boolean)).toHaveLength(1);
  });

  it("caps attempts per prompt", async () => {
    const { playId } = await newPlay();
    for (let i = 0; i < MAX_ATTEMPTS_PER_PROMPT; i++) {
      await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: `guess ${i}` }, at(i * 10));
    }
    await expectError(
      submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, at(500)),
      429,
      "rate_limited",
    );
    // Other prompts are unaffected.
    expect((await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Spain" }, at(600))).correct).toBe(true);
  });

  it("validates input", async () => {
    const { playId } = await newPlay();
    await expectError(submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "   " }, T0), 400, "bad_request");
    await expectError(submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "x".repeat(101) }, T0), 400, "bad_request");
    await expectError(submitAnswer(repo, OTHER, { playId, promptId: "barca-real", input: "figo" }, T0), 400, "bad_request");
  });

  it("rarer answers score more", async () => {
    // Five devices answer Brazil, one answers Uruguay.
    for (let i = 0; i < 5; i++) {
      const dev = `device-brazil-${i}-xxxxxxxx`;
      const { playId } = await getDaily(repo, dev, T0);
      await submitAnswer(repo, dev, { playId, promptId: "wc-winners", input: "Brazil" }, T0);
    }
    const { playId } = await newPlay();
    const rare = await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Uruguay" }, T0);
    const devC = "device-cccccccccccccccc";
    const c = await getDaily(repo, devC, T0);
    const common = await submitAnswer(repo, devC, { playId: c.playId, promptId: "wc-winners", input: "Brazil" }, T0);
    expect(rare.points).toBeGreaterThan(common.points);
  });
});

describe("finish and results", () => {
  it("finishes idempotently and blocks further play", async () => {
    const { playId } = await newPlay();
    await submitAnswer(repo, DEV, { playId, promptId: "barca-real", input: "figo" }, T0);
    const r1 = await finishPlay(repo, DEV, { playId }, at(30000));
    expect(r1).toMatchObject({ playId, date: DAY, final: false });
    expect(r1.results).toHaveLength(2);
    expect(r1.results[0]).toMatchObject({ promptId: "barca-real", position: 1, correct: true, canonicalName: "Luís Figo" });
    expect(r1.results[0].share).toBeGreaterThan(0);
    expect(r1.results[1]).toMatchObject({ correct: false, canonicalName: null, points: 0, tier: null, share: null });
    expect(r1.totalScore).toBe(r1.results[0].points);
    const r2 = await finishPlay(repo, DEV, { playId }, at(40000));
    expect(r2).toEqual(r1);
    expect((await newPlay()).finished).toBe(true);
    await expectError(startPrompt(repo, DEV, { playId, promptId: "wc-winners" }, at(41000)), 409, "already_finished");
    await expectError(submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Spain" }, at(41000)), 409, "already_finished");
    await expectError(finishPlay(repo, OTHER, { playId }, at(41000)), 400, "bad_request");
  });

  it("hides top answers until finished, reveals them after", async () => {
    const { playId } = await newPlay();
    await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Brazil" }, T0);
    const before = await getResults(repo, DEV, DAY, at(1000));
    expect(before.final).toBe(false);
    expect(before.play?.playId).toBe(playId);
    expect(before.prompts.every((p) => p.topAnswers.length === 0)).toBe(true);
    expect(before.prompts.find((p) => p.promptId === "wc-winners")?.totalAnswers).toBe(1);

    const stranger = await getResults(repo, null, DAY, at(1000));
    expect(stranger.play).toBeNull();
    expect(stranger.prompts.every((p) => p.topAnswers.length === 0)).toBe(true);

    await finishPlay(repo, DEV, { playId }, at(2000));
    const after = await getResults(repo, DEV, DAY, at(3000));
    expect(after.prompts.find((p) => p.promptId === "wc-winners")?.topAnswers).toEqual([
      { canonicalName: "Brazil", share: expect.any(Number), tier: expect.any(String) },
    ]);
    expect(JSON.stringify(after)).not.toMatch(/Uruguay/); // unanswered valid answers are never listed

    // Past dates are final and public.
    const past = await getResults(repo, null, DAY, new Date("2027-01-02T12:00:00Z"));
    expect(past.final).toBe(true);
    expect(past.prompts.find((p) => p.promptId === "wc-winners")?.topAnswers).toHaveLength(1);
  });

  it("validates the date and never reveals future dailies", async () => {
    await expectError(getResults(repo, DEV, "2027-13-45", T0), 400, "bad_request");
    await expectError(getResults(repo, DEV, "yesterday", T0), 400, "bad_request");
    await expectError(getResults(repo, DEV, "2027-01-02", T0), 400, "bad_request");
    await expectError(getResults(repo, DEV, "2026-06-01", T0), 404, "no_daily");
  });
});

describe("end-of-day recompute", () => {
  it("rewrites points from final counts, totals plays and closes unfinished ones", async () => {
    const plays: string[] = [];
    for (let i = 0; i < 4; i++) {
      const dev = `device-recompute-${i}-xxxxxx`;
      const { playId } = await getDaily(repo, dev, T0);
      plays.push(playId);
      await submitAnswer(repo, dev, { playId, promptId: "wc-winners", input: i < 3 ? "Brazil" : "Uruguay" }, T0);
    }
    await finishPlay(repo, "device-recompute-0-xxxxxx", { playId: plays[0] }, at(1000));
    const firstPoints = (await repo.getSubmissions(plays[0]))[0].points;

    const summary = await recomputeDay(repo, DAY, new Date("2027-01-02T00:05:00Z"));
    expect(summary).toEqual({ date: DAY, prompts: 2, scoredAnswers: 2, plays: 4 });

    const results = await getResults(repo, "device-recompute-0-xxxxxx", DAY, new Date("2027-01-02T00:06:00Z"));
    expect(results.final).toBe(true);
    const stored = (await repo.getSubmissions(plays[0]))[0];
    expect(stored.points).toBe(results.play?.results.find((r) => r.promptId === "wc-winners")?.points);
    // Brazil got more common since the first answer, so its points dropped.
    expect(stored.points).toBeLessThanOrEqual(firstPoints);
    for (const id of plays) {
      const p = await repo.getPlay(id);
      expect(p?.finishedAt).not.toBeNull();
      const subs = await repo.getSubmissions(id);
      expect(p?.totalScore).toBe(subs.reduce((s, x) => s + x.points, 0));
    }
    // Idempotent.
    expect(await recomputeDay(repo, DAY, new Date("2027-01-02T00:10:00Z"))).toEqual(summary);
  });

  it("previousUtcDate", () => {
    expect(previousUtcDate(new Date("2027-01-01T00:00:30Z"))).toBe("2026-12-31");
  });
});
