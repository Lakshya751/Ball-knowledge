/** Playtest fix batch (client side). */
import { describe, expect, it } from "vitest";
import type { AnswerResponse, DailyResponse, PromptProgress } from "@/lib/types";
import { createMockApi } from "@/lib/client/mock";
import { SKIP_CONFIRM_MS, inputAfterAnswer, resumeFrom, skipTap } from "@/lib/client/play";
import { REAL_SHARE_MIN_ANSWERS, hasRealShares, shareLabel } from "@/lib/client/reveal";

const prompts = [1, 2, 3, 4].map((position) => ({
  id: `p${position}`,
  text: `Prompt ${position}`,
  position,
  timeLimitSeconds: 20,
}));

function prog(position: number, status: PromptProgress["status"], extra: Partial<PromptProgress> = {}): PromptProgress {
  return {
    promptId: `p${position}`,
    position,
    status,
    points: 0,
    tier: null,
    canonicalName: null,
    msRemaining: status === "active" ? 9000 : null,
    attempts: 0,
    ...extra,
  };
}

const daily = (progress?: PromptProgress[]): DailyResponse => ({
  date: "2027-01-01",
  playId: "play",
  finished: false,
  prompts,
  ...(progress ? { progress } : {}),
});

describe("resume from server progress", () => {
  it("restores dots, running total and markers, and continues at the first unfinished prompt", () => {
    const r = resumeFrom(
      daily([
        prog(1, "scored", { points: 40, tier: "header", canonicalName: "Brazil", attempts: 2 }),
        prog(2, "missed", { attempts: 3 }),
        prog(3, "active", { attempts: 1 }),
        prog(4, "unstarted"),
      ]),
      null,
    );
    expect(r.outcomes).toEqual(["hit", "miss", "pending", "pending"]);
    expect(r.points).toEqual([40, 0, 0, 0]);
    expect(r.points.reduce((a, b) => a + b, 0)).toBe(40);
    expect(r.markers).toHaveLength(1);
    expect(r.markers[0]).toMatchObject({ n: 1, tier: "header" });
    expect(r.index).toBe(2);
    expect(r.attempts).toEqual([2, 3, 1, 0]);
    expect(r.done).toBe(false);
  });

  it("never replays a scored prompt (reload during the celebration)", () => {
    // Local storage still says prompt 1 (the advance hadn't run yet), the server says scored.
    const r = resumeFrom(daily([prog(1, "scored", { points: 100, tier: "ball-knowledge" }), prog(2, "unstarted"), prog(3, "unstarted"), prog(4, "unstarted")]), {
      playId: "play",
      index: 0,
    });
    expect(r.index).toBe(1);
    expect(r.outcomes[0]).toBe("hit");
  });

  it("treats locally skipped prompts as missed", () => {
    const r = resumeFrom(daily([prog(1, "active"), prog(2, "unstarted"), prog(3, "unstarted"), prog(4, "unstarted")]), {
      playId: "play",
      index: 1,
      skipped: ["p1"],
    });
    expect(r.outcomes[0]).toBe("miss");
    expect(r.index).toBe(1);
    // ...but only for the same play.
    const other = resumeFrom(daily([prog(1, "active"), prog(2, "unstarted"), prog(3, "unstarted"), prog(4, "unstarted")]), {
      playId: "old-play",
      index: 3,
      skipped: ["p1"],
    });
    expect(other.index).toBe(0);
  });

  it("is done when every prompt is scored or missed", () => {
    const r = resumeFrom(daily([prog(1, "scored", { points: 10, tier: "tap-in" }), prog(2, "missed"), prog(3, "missed"), prog(4, "scored", { points: 65, tier: "worldie" })]), null);
    expect(r.done).toBe(true);
    expect(r.index).toBe(4);
    expect(r.points.reduce((a, b) => a + b, 0)).toBe(75);
  });

  it("falls back to the local index without server progress", () => {
    const r = resumeFrom(daily(), { playId: "play", index: 2 });
    expect(r.index).toBe(2);
    expect(r.outcomes).toEqual(["miss", "miss", "pending", "pending"]);
  });

  it("works end to end with the mock API's progress", async () => {
    let t = Date.parse("2027-01-01T12:00:00Z");
    const api = createMockApi({ now: () => t, storage: null });
    const d = await api.daily();
    await api.answer({ playId: d.playId, promptId: d.prompts[0].id, input: "Figo" });
    await api.start({ playId: d.playId, promptId: d.prompts[1].id });
    t += 4000;
    const again = await api.daily();
    const r = resumeFrom(again, null);
    expect(again.progress![0]).toMatchObject({ status: "scored", canonicalName: "Luís Figo", points: 10 });
    expect(again.progress![1]).toMatchObject({ status: "active", msRemaining: 16000 });
    expect(r.index).toBe(1);
    expect(r.points[0]).toBe(10);
  });
});

describe("answer input after a response", () => {
  const wrong: AnswerResponse = { correct: false, points: 0, tier: null, msRemaining: 9000, reason: "unrecognized" };
  it("keeps and selects the text on a wrong, ambiguous or repeated guess", () => {
    expect(inputAfterAnswer(wrong, "Fgio")).toEqual({ value: "Fgio", select: true });
    expect(inputAfterAnswer({ ...wrong, reason: "ambiguous", candidates: ["A", "B"] }, "Ronaldo")).toEqual({ value: "Ronaldo", select: true });
    expect(inputAfterAnswer({ ...wrong, reason: undefined, alreadyUsed: true }, "Messi")).toEqual({ value: "Messi", select: true });
  });
  it("locks on correct and clears on time-out", () => {
    expect(inputAfterAnswer({ correct: true, points: 10, tier: "tap-in", msRemaining: 1 }, "Figo").select).toBe(false);
    expect(inputAfterAnswer({ correct: false, timedOut: true, points: 0, tier: null, msRemaining: 0 }, "x")).toEqual({ value: "", select: false });
  });
});

describe("two-tap skip", () => {
  it("arms on the first tap and skips on a second tap within 3s", () => {
    const first = skipTap(null, 1000);
    expect(first).toEqual({ action: "arm", armedAt: 1000 });
    expect(skipTap(first.armedAt, 1000 + SKIP_CONFIRM_MS - 1)).toEqual({ action: "skip", armedAt: null });
  });
  it("reverts after 3s: a late tap just re-arms", () => {
    expect(SKIP_CONFIRM_MS).toBe(3000);
    expect(skipTap(1000, 1000 + SKIP_CONFIRM_MS)).toEqual({ action: "arm", armedAt: 4000 });
  });
});

describe("real vs estimated percentages", () => {
  it("shows real % only from 30 real answers", () => {
    expect(REAL_SHARE_MIN_ANSWERS).toBe(30);
    expect(hasRealShares(29)).toBe(false);
    expect(hasRealShares(30)).toBe(true);
    expect(hasRealShares(undefined)).toBe(false);
    expect(shareLabel(0.13, 1)).toBeNull();
    expect(shareLabel(0.13, 29)).toBeNull();
    expect(shareLabel(0.13, 30)).toBe("13% of players");
    expect(shareLabel(0.004, 500)).toBe("<1% of players");
    expect(shareLabel(null, 500)).toBeNull();
  });
});

describe("mock ambiguity candidates", () => {
  it("offers in-set candidates, and tapping one is a normal guess", async () => {
    const api = createMockApi({ storage: null, now: () => Date.parse("2027-01-01T12:00:00Z") });
    const d = await api.daily();
    const italian = d.prompts[6].id;
    const r = await api.answer({ playId: d.playId, promptId: italian, input: "Milan" });
    expect(r).toMatchObject({ correct: false, reason: "ambiguous" });
    expect(r.candidates).toEqual(["Inter Milan", "AC Milan"]);
    expect(r.candidates!.length).toBeLessThanOrEqual(4);
    const ok = await api.answer({ playId: d.playId, promptId: italian, input: r.candidates![1] });
    expect(ok).toMatchObject({ correct: true, canonicalName: "AC Milan" });
  });
});
