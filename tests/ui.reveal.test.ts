import { describe, expect, it, vi } from "vitest";
import type { RevealAnswer, RevealResponse, Tier } from "@/lib/types";
import { ApiRequestError, createGameApi, createHttpApi, type GameApi } from "@/lib/client/api";
import { createMockApi, mockEntityId } from "@/lib/client/mock";
import {
  REVEAL_TIER_ORDER,
  createRevealCache,
  filterAnswers,
  formatPercent,
  matchesQuery,
  othersWhoChose,
  tierCounts,
  yourAnswer,
} from "@/lib/client/reveal";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function newMock() {
  let t = Date.parse("2027-01-01T12:00:00Z");
  const api = createMockApi({ now: () => t, storage: null });
  return { api, advance: (ms: number) => (t += ms) };
}

describe("reveal API client", () => {
  it("GETs /api/reveal/:date/:promptId with encoded segments", async () => {
    const urls: string[] = [];
    const api = createHttpApi(async (url) => {
      urls.push(url);
      return json(200, { answers: [] });
    });
    await api.reveal("2027-01-01", "barcelona-and-real-madrid");
    await api.reveal("2027-01-01", "a/b");
    expect(urls).toEqual(["/api/reveal/2027-01-01/barcelona-and-real-madrid", "/api/reveal/2027-01-01/a%2Fb"]);
  });

  it("maps 403 not_revealed to an ApiRequestError", async () => {
    const api = createHttpApi(async () => json(403, { error: "Finish first", code: "not_revealed" }));
    await expect(api.reveal("2027-01-01", "p")).rejects.toMatchObject({ status: 403, code: "not_revealed" });
  });

  it("treats a missing route (HTML 404) as not implemented", async () => {
    const api = createHttpApi(async () => new Response("<html>404</html>", { status: 404 }));
    await expect(api.reveal("2027-01-01", "p")).rejects.toMatchObject({ code: "not_implemented" });
  });

  it("does not switch to the mock mid-session once the real API has worked", async () => {
    const real: GameApi = {
      daily: async () => ({ date: "2027-01-01", playId: "real", prompts: [], finished: true }),
      start: vi.fn(),
      answer: vi.fn(),
      finish: vi.fn(),
      results: vi.fn(),
      reveal: async () => {
        throw new ApiRequestError(501, "not_implemented", "nope");
      },
    };
    const loadMock = vi.fn(async () => createMockApi({ storage: null }));
    const api = createGameApi({ http: real, loadMock, useMock: false });
    await api.daily();
    await expect(api.reveal("2027-01-01", "p")).rejects.toMatchObject({ code: "not_implemented" });
    expect(loadMock).not.toHaveBeenCalled();
    expect(api.isMock()).toBe(false);
  });
});

describe("mock reveal gating", () => {
  it("is 403 before finishing, then lists every answer rarest first", async () => {
    const { api } = newMock();
    const d = await api.daily();
    const promptId = d.prompts[0].id;
    await expect(api.reveal(d.date, promptId)).rejects.toMatchObject({ status: 403, code: "not_revealed" });

    await api.answer({ playId: d.playId, promptId, input: "Luis Figo" });
    await api.finish({ playId: d.playId });
    const r = await api.reveal(d.date, promptId);
    expect(r).toMatchObject({ date: d.date, promptId, position: 1, final: false });
    expect(r.answers.length).toBeGreaterThan(5);
    for (let i = 1; i < r.answers.length; i++) {
      expect(r.answers[i - 1].points).toBeGreaterThanOrEqual(r.answers[i].points);
    }
    expect(r.yourEntityId).toBe(mockEntityId("Luís Figo"));
    expect(yourAnswer(r)?.canonicalName).toBe("Luís Figo");
    expect(r.totalAnswers).toBe(r.answers.reduce((s, a) => s + a.count, 0));
    expect(r.answers.some((a) => a.count === 0)).toBe(true); // unfound gems to tease
  });

  it("serves past days without a play, rejects future dates and unknown prompts", async () => {
    const { api } = newMock();
    const d = await api.daily();
    const past = await api.reveal("2026-12-31", d.prompts[2].id);
    expect(past.yourEntityId).toBeNull();
    expect(past.final).toBe(true);
    await expect(api.reveal("2027-01-02", d.prompts[0].id)).rejects.toMatchObject({ code: "bad_request" });
    await expect(api.reveal("nope", d.prompts[0].id)).rejects.toMatchObject({ code: "bad_request" });
    await expect(api.reveal(d.date, "nope")).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});

function ans(name: string, tier: Tier, count = 3, share = 0.05): RevealAnswer {
  return { entityId: `e:${name}`, canonicalName: name, tier, points: 0, share, count };
}

const answers: RevealAnswer[] = [
  ans("Ricardo Zamora", "ball-knowledge", 0),
  ans("Robert Prosinečki", "ball-knowledge", 2),
  ans("Javier Saviola", "hidden-gem"),
  ans("Samuel Eto'o", "worldie"),
  ans("Luis Enrique", "header"),
  ans("Luís Figo", "tap-in", 400, 0.31),
  ans("Ronaldo Nazário", "tap-in", 200, 0.17),
];

describe("reveal filter, search and counts", () => {
  it("counts answers per tier on the client", () => {
    expect(tierCounts(answers)).toEqual({
      all: 7,
      "ball-knowledge": 2,
      "hidden-gem": 1,
      worldie: 1,
      header: 1,
      "tap-in": 2,
    });
    expect(tierCounts([]).all).toBe(0);
    expect(REVEAL_TIER_ORDER[0]).toBe("ball-knowledge");
    expect(REVEAL_TIER_ORDER.at(-1)).toBe("tap-in");
  });

  it("searches accent- and punctuation-insensitively", () => {
    expect(matchesQuery("Luís Figo", "luis")).toBe(true);
    expect(matchesQuery("Robert Prosinečki", "PROSINECKI")).toBe(true);
    expect(matchesQuery("Samuel Eto'o", "etoo")).toBe(true);
    expect(matchesQuery("Ronaldo Nazário", "nazario ronaldo")).toBe(true);
    expect(matchesQuery("Luís Figo", "  ")).toBe(true);
    expect(matchesQuery("Luís Figo", "messi")).toBe(false);
  });

  it("combines tier chip and search, keeping server order", () => {
    expect(filterAnswers(answers, { tier: null, query: "" })).toHaveLength(7);
    expect(filterAnswers(answers, { tier: "tap-in", query: "" }).map((a) => a.canonicalName)).toEqual([
      "Luís Figo",
      "Ronaldo Nazário",
    ]);
    expect(filterAnswers(answers, { tier: null, query: "lu" }).map((a) => a.canonicalName)).toEqual([
      "Luis Enrique",
      "Luís Figo",
    ]);
    expect(filterAnswers(answers, { tier: "header", query: "figo" })).toEqual([]);
  });

  it("formats 'others who chose this' and percentages", () => {
    expect(othersWhoChose(ans("x", "tap-in", 124))).toBe(123);
    expect(othersWhoChose(ans("x", "tap-in", 1))).toBe(0);
    expect(othersWhoChose(ans("x", "tap-in", 0))).toBe(0);
    expect(formatPercent(0.314)).toBe("31%");
    expect(formatPercent(0.004)).toBe("<1%");
    expect(formatPercent(0)).toBe("0%");
  });

  it("finds your answer, or null when you missed", () => {
    const base: RevealResponse = {
      date: "2027-01-01",
      promptId: "p",
      position: 1,
      text: "t",
      final: false,
      totalAnswers: 0,
      yourEntityId: "e:Luís Figo",
      answers,
    };
    expect(yourAnswer(base)?.canonicalName).toBe("Luís Figo");
    expect(yourAnswer({ ...base, yourEntityId: null })).toBeNull();
  });

  it("caches successful reveals per prompt but retries failures", async () => {
    let calls = 0;
    let fail = true;
    const cache = createRevealCache({
      reveal: async (date, promptId) => {
        calls++;
        if (fail) throw new ApiRequestError(403, "not_revealed", "no");
        return { date, promptId } as RevealResponse;
      },
    });
    await expect(cache.get("2027-01-01", "p")).rejects.toBeInstanceOf(ApiRequestError);
    await Promise.resolve();
    fail = false;
    await cache.get("2027-01-01", "p");
    await cache.get("2027-01-01", "p");
    await cache.get("2027-01-01", "q");
    expect(calls).toBe(3);
  });
});
