import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

import { GET as revealRoute } from "@/app/api/reveal/[date]/[promptId]/route";
import { GameError } from "@/lib/game/errors";
import { getReveal } from "@/lib/game/reveal";
import { finishPlay, getDaily, getResults, recomputeDay, submitAnswer } from "@/lib/game/service";
import { DEVICE_COOKIE } from "@/lib/device";
import { setRepository } from "@/lib/repo";
import type { MemoryRepository } from "@/lib/repo/memory";
import { TIER_POINTS, type RevealResponse } from "@/lib/types";
import { fixtureSeed, makeRepo } from "./api.fixtures";

const DAY = "2027-01-01";
const T0 = new Date(`${DAY}T10:00:00.000Z`);
const NEXT_DAY = new Date("2027-01-02T10:00:00.000Z");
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

const answerIds = (promptId: string) =>
  fixtureSeed()
    .promptAnswers.filter((a) => a.promptId === promptId)
    .map((a) => a.entityId)
    .sort();

let repo: MemoryRepository;
beforeEach(() => {
  repo = makeRepo();
});

async function playAndAnswer(device: string, promptId: string, input: string, finish = false) {
  const { playId } = await getDaily(repo, device, T0);
  await submitAnswer(repo, device, { playId, promptId, input }, T0);
  if (finish) await finishPlay(repo, device, { playId }, T0);
  return playId;
}

describe("getReveal gating", () => {
  it("403 before finishing, 200 after", async () => {
    const { playId } = await getDaily(repo, DEV, T0);
    await submitAnswer(repo, DEV, { playId, promptId: "wc-winners", input: "Uruguay" }, T0);
    await expectError(getReveal(repo, DEV, DAY, "wc-winners", T0), 403, "not_revealed");
    await finishPlay(repo, DEV, { playId }, T0);
    const r = await getReveal(repo, DEV, DAY, "wc-winners", T0);
    expect(r).toMatchObject({ date: DAY, promptId: "wc-winners", position: 2, final: false, yourEntityId: "country:uruguay", totalAnswers: 1 });
  });

  it("403 for today without a device or without a play", async () => {
    await expectError(getReveal(repo, null, DAY, "wc-winners", T0), 403, "not_revealed");
    await expectError(getReveal(repo, "device-unknown-0000000000", DAY, "wc-winners", T0), 403, "not_revealed");
  });

  it("another device's finished play does not unlock it", async () => {
    await playAndAnswer(OTHER, "wc-winners", "Brazil", true);
    await getDaily(repo, DEV, T0); // DEV has an unfinished play
    await expectError(getReveal(repo, DEV, DAY, "wc-winners", T0), 403, "not_revealed");
    await expectError(getReveal(repo, null, DAY, "wc-winners", T0), 403, "not_revealed");
  });

  it("past dates are always allowed, with or without a play", async () => {
    await playAndAnswer(DEV, "barca-real", "Figo"); // never finished
    const anon = await getReveal(repo, null, DAY, "barca-real", NEXT_DAY);
    expect(anon.final).toBe(true);
    expect(anon.yourEntityId).toBeNull();
    const mine = await getReveal(repo, DEV, DAY, "barca-real", NEXT_DAY);
    expect(mine.yourEntityId).toBe("player:luis-figo");
  });

  it("404 for a prompt not scheduled on the date; 400 for bad or future dates", async () => {
    await expectError(getReveal(repo, null, DAY, "nope", NEXT_DAY), 404, "not_found");
    // barca-real is scheduled on 2027-01-01 only, not on 2027-01-02.
    await expectError(getReveal(repo, null, "2027-01-02", "barca-real", new Date("2027-01-03T00:00:00Z")), 404, "not_found");
    await expectError(getReveal(repo, null, "2027-02-30x", "wc-winners", T0), 400, "bad_request");
    await expectError(getReveal(repo, null, "2027-01-02", "wc-winners", T0), 400, "bad_request");
  });
});

describe("getReveal content", () => {
  it("lists every accepted answer (not just given ones), sorted by points then name", async () => {
    await playAndAnswer(DEV, "wc-winners", "Brazil", true);
    const r = await getReveal(repo, DEV, DAY, "wc-winners", T0);
    expect(r.answers.map((a) => a.entityId).sort()).toEqual(answerIds("wc-winners"));
    for (let i = 1; i < r.answers.length; i++) {
      const [a, b] = [r.answers[i - 1], r.answers[i]];
      expect(a.points > b.points || (a.points === b.points && a.canonicalName.localeCompare(b.canonicalName) <= 0)).toBe(true);
    }
    for (const a of r.answers) {
      expect(a.points).toBe(TIER_POINTS[a.tier]);
      expect(a.share).toBeGreaterThanOrEqual(0);
      expect(a.count).toBe(a.entityId === "country:brazil" ? 1 : 0);
    }
  });

  it("only ever contains the requested prompt's answers", async () => {
    const r = await getReveal(repo, null, "2027-01-02", "wc-winners", new Date("2027-01-03T00:00:00Z"));
    expect(r.answers.map((a) => a.entityId).sort()).toEqual(answerIds("wc-winners"));
    expect(JSON.stringify(r)).not.toMatch(/player:/);
  });

  it("matches /api/results points, tiers and shares, live and after finalize", async () => {
    for (let i = 0; i < 6; i++) await playAndAnswer(`device-many-${i}-xxxxxxxxx`, "wc-winners", i < 4 ? "Brazil" : "Spain", true);
    await playAndAnswer(DEV, "wc-winners", "Uruguay", true);

    const check = async (now: Date) => {
      const reveal = await getReveal(repo, DEV, DAY, "wc-winners", now);
      const results = await getResults(repo, DEV, DAY, now);
      const mine = results.play!.results.find((x) => x.promptId === "wc-winners")!;
      const revealMine = reveal.answers.find((a) => a.entityId === reveal.yourEntityId)!;
      expect(revealMine).toMatchObject({ canonicalName: mine.canonicalName, points: mine.points, tier: mine.tier, share: mine.share });
      const top = results.prompts.find((p) => p.promptId === "wc-winners")!;
      expect(reveal.totalAnswers).toBe(top.totalAnswers);
      for (const t of top.topAnswers) {
        const a = reveal.answers.find((x) => x.canonicalName === t.canonicalName)!;
        expect({ share: a.share, tier: a.tier }).toEqual({ share: t.share, tier: t.tier });
      }
      expect(reveal.answers.find((a) => a.entityId === "country:brazil")?.count).toBe(4);
    };
    await check(T0);
    await recomputeDay(repo, DAY, NEXT_DAY);
    await check(NEXT_DAY);
    // Finalized stored points equal the revealed points.
    const reveal = await getReveal(repo, DEV, DAY, "wc-winners", NEXT_DAY);
    const plays = await repo.getPlaysForDate(DAY);
    const me = plays.find((p) => p.deviceId === DEV)!;
    const stored = (await repo.getSubmissions(me.id)).find((s) => s.isCorrect)!;
    expect(stored.points).toBe(reveal.answers.find((a) => a.entityId === "country:uruguay")!.points);
  });
});

describe("GET /api/reveal/:date/:promptId route", () => {
  const call = (date: string, promptId: string) =>
    revealRoute(new Request(`http://test/api/reveal/${date}/${promptId}`) as unknown as NextRequest, {
      params: Promise.resolve({ date, promptId }),
    });

  beforeEach(() => {
    jar.clear();
    setRepository(repo);
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
    setRepository(undefined);
  });

  it("gates by the device cookie", async () => {
    jar.set(DEVICE_COOKIE, DEV);
    const playId = await playAndAnswer(DEV, "barca-real", "Hagi");
    const before = await call(DAY, "barca-real");
    expect(before.status).toBe(403);
    expect(await before.json()).toEqual({ error: expect.any(String), code: "not_revealed" });
    expect(before.headers.get("cache-control")).toBe("no-store");

    await finishPlay(repo, DEV, { playId }, T0);
    const after = await call(DAY, "barca-real");
    expect(after.status).toBe(200);
    const body = (await after.json()) as RevealResponse;
    expect(body.yourEntityId).toBe("player:gheorghe-hagi");
    expect(body.answers.map((a) => a.entityId).sort()).toEqual(answerIds("barca-real"));

    jar.set(DEVICE_COOKIE, OTHER);
    expect((await call(DAY, "barca-real")).status).toBe(403);
    expect((await call(DAY, "nope")).status).toBe(404);
    expect((await call("bad", "barca-real")).status).toBe(400);
  });
});
