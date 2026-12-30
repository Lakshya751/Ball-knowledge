import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, createGameApi, createHttpApi, type GameApi } from "@/lib/client/api";
import { createMockApi, mockNormalize } from "@/lib/client/mock";

function clock(start = Date.parse("2027-01-01T12:00:00Z")) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

function newMock() {
  const c = clock();
  const api = createMockApi({ now: c.now, storage: null });
  return { api, c };
}

describe("mock API flow", () => {
  it("serves 7 prompts without answers and a stable play", async () => {
    const { api } = newMock();
    const d = await api.daily();
    expect(d.date).toBe("2027-01-01");
    expect(d.finished).toBe(false);
    expect(d.prompts).toHaveLength(7);
    expect(d.prompts.map((p) => p.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const p of d.prompts) {
      expect(Object.keys(p).sort()).toEqual(["id", "position", "text", "timeLimitSeconds"]);
    }
    expect((await api.daily()).playId).toBe(d.playId);
  });

  it("starts the clock idempotently and counts down", async () => {
    const { api, c } = newMock();
    const d = await api.daily();
    const pid = d.prompts[0].id;
    const s1 = await api.start({ playId: d.playId, promptId: pid });
    expect(s1.msRemaining).toBe(20_000);
    c.advance(5_000);
    const s2 = await api.start({ playId: d.playId, promptId: pid });
    expect(s2.startedAt).toBe(s1.startedAt);
    expect(s2.msRemaining).toBe(15_000);
  });

  it("scores correct answers (accents/aliases), rejects wrong ones and repeats", async () => {
    const { api, c } = newMock();
    const d = await api.daily();
    const playId = d.playId;
    const promptId = d.prompts[0].id; // Barcelona & Real Madrid
    await api.start({ playId, promptId });
    c.advance(3_000);

    const wrong = await api.answer({ playId, promptId, input: "Lionel Messi" });
    expect(wrong).toMatchObject({ correct: false, points: 0, tier: null, msRemaining: 17_000 });
    expect(wrong.alreadyUsed).toBeUndefined();

    const repeat = await api.answer({ playId, promptId, input: "lionel  MESSI!" });
    expect(repeat).toMatchObject({ correct: false, alreadyUsed: true });

    const hit = await api.answer({ playId, promptId, input: "luis FIGO" });
    expect(hit.correct).toBe(true);
    expect(hit.canonicalName).toBe("Luís Figo");
    expect(hit.tier).toBe("tap-in");
    expect(hit.points).toBe(10); // 31% share -> Tap-in, 10 points

    const again = await api.answer({ playId, promptId, input: "Prosinecki" });
    expect(again).toMatchObject({ correct: false, alreadyUsed: true, points: 0 });
  });

  it("times out answers after the limit plus grace", async () => {
    const { api, c } = newMock();
    const d = await api.daily();
    const promptId = d.prompts[1].id;
    await api.start({ playId: d.playId, promptId });
    c.advance(20_000 + 1_000); // within grace: still accepted
    const late = await api.answer({ playId: d.playId, promptId, input: "Brazil" });
    expect(late.correct).toBe(true);
    expect(late.msRemaining).toBe(0);

    const p3 = d.prompts[2].id;
    await api.start({ playId: d.playId, promptId: p3 });
    c.advance(25_000);
    const tooLate = await api.answer({ playId: d.playId, promptId: p3, input: "Real Madrid" });
    expect(tooLate).toMatchObject({ correct: false, timedOut: true, msRemaining: 0 });
  });

  it("finishes idempotently, reveals results and blocks further play", async () => {
    const { api } = newMock();
    const d = await api.daily();
    await api.answer({ playId: d.playId, promptId: d.prompts[1].id, input: "Uruguay" });
    await api.answer({ playId: d.playId, promptId: d.prompts[0].id, input: "Ricardo Zamora" });

    const before = await api.results(d.date);
    expect(before.play).toBeNull();
    expect(before.prompts.every((p) => p.topAnswers.length === 0)).toBe(true);

    const r1 = await api.finish({ playId: d.playId });
    const r2 = await api.finish({ playId: d.playId });
    expect(r2).toEqual(r1);
    expect(r1.final).toBe(false);
    expect(r1.results).toHaveLength(7);
    expect(r1.results[1]).toMatchObject({ correct: true, tier: "ball-knowledge", canonicalName: "Uruguay" });
    expect(r1.results[0].tier).toBe("ball-knowledge");
    expect(r1.results[2]).toMatchObject({ correct: false, canonicalName: null, points: 0, tier: null, share: null });
    expect(r1.totalScore).toBe(r1.results.reduce((s, r) => s + r.points, 0));

    expect((await api.daily()).finished).toBe(true);
    await expect(api.start({ playId: d.playId, promptId: d.prompts[3].id })).rejects.toMatchObject({
      code: "already_finished",
      status: 409,
    });

    const after = await api.results(d.date);
    expect(after.play).toEqual(r1);
    expect(after.prompts[0].topAnswers[0].canonicalName).toBe("Luís Figo");
  });

  it("rejects unknown plays and prompts with bad_request", async () => {
    const { api } = newMock();
    const d = await api.daily();
    await expect(api.start({ playId: "nope", promptId: d.prompts[0].id })).rejects.toMatchObject({ code: "bad_request" });
    await expect(api.answer({ playId: d.playId, promptId: "nope", input: "x" })).rejects.toBeInstanceOf(ApiRequestError);
  });

  it("starts a fresh play on a new UTC day", async () => {
    const { api, c } = newMock();
    const d1 = await api.daily();
    c.advance(24 * 3600 * 1000);
    const d2 = await api.daily();
    expect(d2.date).toBe("2027-01-02");
    expect(d2.playId).not.toBe(d1.playId);
  });

  it("explains rejections with a reason", async () => {
    const { api } = newMock();
    const d = await api.daily();
    const italian = d.prompts[6].id;
    const amb = await api.answer({ playId: d.playId, promptId: italian, input: "Milan" });
    expect(amb).toMatchObject({ correct: false, reason: "ambiguous" });
    const known = await api.answer({ playId: d.playId, promptId: italian, input: "Brazil" });
    expect(known).toMatchObject({ correct: false, reason: "not-in-answer-set" });
    const junk = await api.answer({ playId: d.playId, promptId: italian, input: "zzz" });
    expect(junk).toMatchObject({ correct: false, reason: "unrecognized" });
    const ok = await api.answer({ playId: d.playId, promptId: italian, input: "AC Milan" });
    expect(ok).toMatchObject({ correct: true, tier: "header" });
    expect(ok.points).toBe(40); // 18% share -> Header
  });

  it("normalizes input like the server intends", () => {
    expect(mockNormalize("  Samuel Eto’o ")).toBe("samuel etoo");
    expect(mockNormalize("Arsène  Wenger")).toBe("arsene wenger");
    expect(mockNormalize("The Netherlands")).toBe("netherlands");
  });
});

describe("HTTP client + mock switch", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("calls the documented routes with JSON bodies", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return json(200, { ok: true });
    });
    const api = createHttpApi(fetchImpl);
    await api.daily();
    await api.start({ playId: "p", promptId: "q" });
    await api.answer({ playId: "p", promptId: "q", input: "figo" });
    await api.finish({ playId: "p" });
    await api.results("2027-01-01");
    expect(calls.map(([u, i]) => `${i?.method ?? "GET"} ${u}`)).toEqual([
      "GET /api/daily",
      "POST /api/start",
      "POST /api/answer",
      "POST /api/finish",
      "GET /api/results/2027-01-01",
    ]);
    expect(JSON.parse(String(calls[2][1]?.body))).toEqual({ playId: "p", promptId: "q", input: "figo" });
  });

  it("maps ApiError bodies to ApiRequestError", async () => {
    const api = createHttpApi(async () => json(404, { error: "Nothing today", code: "no_daily" }));
    await expect(api.daily()).rejects.toMatchObject({ status: 404, code: "no_daily", message: "Nothing today" });
  });

  it("falls back to the mock on 501 and stays there", async () => {
    const fetchImpl = vi.fn(async () => json(501, { error: "Not implemented", code: "internal" }));
    const mock = createMockApi({ storage: null });
    const onFallback = vi.fn();
    const api = createGameApi({ http: createHttpApi(fetchImpl), loadMock: async () => mock, onFallback });
    expect(api.isMock()).toBe(false);
    const d = await api.daily();
    expect(d.prompts).toHaveLength(7);
    expect(api.isMock()).toBe(true);
    await api.start({ playId: d.playId, promptId: d.prompts[0].id });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it("uses the real API when it works and surfaces real errors", async () => {
    const real: GameApi = {
      daily: async () => ({ date: "2027-01-01", playId: "real", prompts: [], finished: false }),
      start: async () => {
        throw new ApiRequestError(409, "already_finished", "done");
      },
      answer: async () => ({ correct: false, points: 0, tier: null, msRemaining: 0 }),
      finish: async () => ({ playId: "real", date: "2027-01-01", totalScore: 0, results: [], final: false }),
      reveal: async () => {
        throw new ApiRequestError(403, "not_revealed", "locked");
      },
      results: async (date) => ({ date, final: false, play: null, prompts: [] }),
    };
    const loadMock = vi.fn(async () => createMockApi({ storage: null }));
    const api = createGameApi({ http: real, loadMock, useMock: false });
    expect((await api.daily()).playId).toBe("real");
    await expect(api.start({ playId: "real", promptId: "x" })).rejects.toMatchObject({ code: "already_finished" });
    expect(loadMock).not.toHaveBeenCalled();
    expect(api.isMock()).toBe(false);
  });

  it("uses the mock directly when forced (NEXT_PUBLIC_USE_MOCK_API=1)", async () => {
    const http = createHttpApi(vi.fn());
    const api = createGameApi({ http, useMock: true, loadMock: async () => createMockApi({ storage: null }) });
    expect((await api.daily()).prompts).toHaveLength(7);
  });
});
