import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

// Minimal stand-in for next/headers cookies() outside a request scope.
const jar = new Map<string, string>();
const setCalls: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      setCalls.push({ name, value, options });
      jar.set(name, value);
    },
  }),
}));

import { GET as daily } from "@/app/api/daily/route";
import { POST as start } from "@/app/api/start/route";
import { POST as answer } from "@/app/api/answer/route";
import { POST as finish } from "@/app/api/finish/route";
import { GET as results } from "@/app/api/results/[date]/route";
import { GET as cron } from "@/app/api/cron/recompute/route";
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE } from "@/lib/device";
import { setRepository } from "@/lib/repo";
import type { AnswerResponse, DailyResponse, DailyResultsResponse, PlayResult } from "@/lib/types";
import { makeRepo } from "./api.fixtures";

const post = (body: unknown) =>
  new Request("http://test/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const resultsFor = (date: string) =>
  results(new Request(`http://test/api/results/${date}`) as unknown as NextRequest, {
    params: Promise.resolve({ date }),
  });

beforeEach(() => {
  jar.clear();
  setCalls.length = 0;
  setRepository(makeRepo());
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  setRepository(undefined);
  delete process.env.CRON_SECRET;
});

describe("API routes", () => {
  it("sets an httpOnly, long-lived device cookie and plays a full daily", async () => {
    const res = await daily();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as DailyResponse;
    expect(setCalls).toHaveLength(1);
    expect(setCalls[0]).toMatchObject({
      name: DEVICE_COOKIE,
      options: { httpOnly: true, maxAge: DEVICE_COOKIE_MAX_AGE, path: "/", sameSite: "lax" },
    });

    // Same device -> same play, cookie not reset.
    const again = (await (await daily()).json()) as DailyResponse;
    expect(again.playId).toBe(body.playId);
    expect(setCalls).toHaveLength(1);

    const s = await start(post({ playId: body.playId, promptId: "barca-real" }));
    expect(s.status).toBe(200);
    expect(await s.json()).toMatchObject({ promptId: "barca-real", msRemaining: 20000 });

    vi.advanceTimersByTime(4000);
    const a = await answer(post({ playId: body.playId, promptId: "barca-real", input: "Figo" }));
    const ar = (await a.json()) as AnswerResponse;
    expect(ar).toMatchObject({ correct: true, canonicalName: "Luís Figo", msRemaining: 16000 });

    const f = await finish(post({ playId: body.playId }));
    const fr = (await f.json()) as PlayResult;
    expect(f.status).toBe(200);
    expect(fr.totalScore).toBeGreaterThan(0);

    const r = await resultsFor("2027-01-01");
    const rr = (await r.json()) as DailyResultsResponse;
    expect(rr.play?.playId).toBe(body.playId);
    expect(rr.prompts[0].topAnswers[0].canonicalName).toBe("Luís Figo");

    const blocked = await answer(post({ playId: body.playId, promptId: "wc-winners", input: "Brazil" }));
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({ error: expect.any(String), code: "already_finished" });
  });

  it("times out on the server clock", async () => {
    const { playId } = (await (await daily()).json()) as DailyResponse;
    await start(post({ playId, promptId: "wc-winners" }));
    vi.advanceTimersByTime(25000);
    const res = await answer(post({ playId, promptId: "wc-winners", input: "Brazil" }));
    expect(await res.json()).toEqual({ correct: false, timedOut: true, points: 0, tier: null, msRemaining: 0 });
  });

  it("validates bodies and identity", async () => {
    const { playId } = (await (await daily()).json()) as DailyResponse;
    const cases: Array<[Response, number]> = [
      [await answer(post("not json")), 400],
      [await answer(post([1, 2])), 400],
      [await answer(post({ playId, promptId: "barca-real" })), 400],
      [await answer(post({ playId, promptId: "barca-real", input: 42 })), 400],
      [await start(post({ playId: "", promptId: "barca-real" })), 400],
      [await finish(post({})), 400],
      [await answer(post({ playId, promptId: "barca-real", input: "x".repeat(5000) })), 400],
    ];
    for (const [res, status] of cases) {
      expect(res.status).toBe(status);
      expect((await res.json()).code).toBe("bad_request");
    }
    // A different device cannot use this play.
    jar.set(DEVICE_COOKIE, "someone-else-0000000000");
    const stolen = await answer(post({ playId, promptId: "barca-real", input: "figo" }));
    expect(stolen.status).toBe(400);
    // Missing cookie on results -> no play, still 200.
    jar.clear();
    const r = await resultsFor("2027-01-01");
    expect(r.status).toBe(200);
    expect(((await r.json()) as DailyResultsResponse).play).toBeNull();
    expect((await resultsFor("garbage")).status).toBe(400);
  });

  it("replaces a malformed device cookie", async () => {
    jar.set(DEVICE_COOKIE, "<script>");
    await daily();
    expect(setCalls).toHaveLength(1);
    expect(jar.get(DEVICE_COOKIE)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("never leaks the answer set", async () => {
    const { playId } = (await (await daily()).json()) as DailyResponse;
    const bodies = [
      await (await start(post({ playId, promptId: "barca-real" }))).text(),
      await (await answer(post({ playId, promptId: "barca-real", input: "Laudrup x" }))).text(),
      await (await answer(post({ playId, promptId: "barca-real", input: "Lionel Messi" }))).text(),
      await (await resultsFor("2027-01-01")).text(),
    ];
    for (const b of bodies) expect(b).not.toMatch(/Figo|Hagi|Saviola|Eto|player:/);
  });
});

describe("cron recompute route", () => {
  const cronReq = (auth?: string, query = "") =>
    new Request(`http://test/api/cron/recompute${query}`, {
      headers: auth ? { authorization: auth } : {},
    }) as unknown as NextRequest;

  it("requires CRON_SECRET", async () => {
    expect((await cron(cronReq("Bearer x"))).status).toBe(401); // not configured
    process.env.CRON_SECRET = "s3cret-value";
    expect((await cron(cronReq())).status).toBe(401);
    expect((await cron(cronReq("Bearer wrong"))).status).toBe(401);
  });

  it("finalizes the previous UTC day (or ?date=)", async () => {
    process.env.CRON_SECRET = "s3cret-value";
    const { playId } = (await (await daily()).json()) as DailyResponse;
    await answer(post({ playId, promptId: "wc-winners", input: "Brazil" }));
    vi.setSystemTime(new Date("2027-01-02T00:05:00Z"));
    const res = await cron(cronReq("Bearer s3cret-value"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ date: "2027-01-01", prompts: 2, plays: 1 });
    const explicit = await cron(cronReq("Bearer s3cret-value", "?date=2027-01-01"));
    expect(explicit.status).toBe(200);
    const bad = await cron(cronReq("Bearer s3cret-value", "?date=nope"));
    expect(bad.status).toBe(400);
  });
});
