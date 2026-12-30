import { describe, expect, it } from "vitest";
import {
  blendedShare,
  pointsForShare,
  priorMasses,
  tierForRank,
  PRIOR_SHARPNESS,
  PromptScorer,
  tierForShare,
} from "@/lib/scoring";
import { PRIOR_BLEND_THRESHOLD } from "@/lib/types";

describe("pointsForShare", () => {
  it.each([
    [0, 100],
    [0.0099, 100],
    [0.01, 85],
    [0.0499, 85],
    [0.05, 65],
    [0.0999, 65],
    [0.1, 40],
    [0.2, 40],
    [0.2001, 10],
    [1, 10],
  ])("share %f -> %i points", (share, points) => {
    expect(pointsForShare(share)).toBe(points);
  });

  it("clamps out-of-range and non-finite input", () => {
    expect(pointsForShare(-1)).toBe(100);
    expect(pointsForShare(2)).toBe(10);
    expect(pointsForShare(Number.NaN)).toBe(100);
  });

  it("spreads popular vs rare answers far apart (regression: common answer scored 79)", () => {
    // ~16% share is roughly what the most famous player in a 23-man squad gets.
    expect(pointsForShare(0.16)).toBe(40);
    expect(pointsForShare(0.3)).toBe(10);
    expect(pointsForShare(0.001)).toBe(100);
  });

  it("is monotonically non-increasing", () => {
    let last = Infinity;
    for (let s = 0; s <= 1; s += 0.001) {
      const p = pointsForShare(s);
      expect(p).toBeLessThanOrEqual(last);
      last = p;
    }
  });
});

describe("tierForShare boundaries", () => {
  it.each([
    [0, "ball-knowledge"],
    [0.0099, "ball-knowledge"],
    [0.01, "hidden-gem"],
    [0.0499, "hidden-gem"],
    [0.05, "worldie"],
    [0.0999, "worldie"],
    [0.1, "header"],
    [0.2, "header"],
    [0.2001, "tap-in"],
    [1, "tap-in"],
  ] as const)("share %f -> %s", (share, tier) => {
    expect(tierForShare(share)).toBe(tier);
  });
});

describe("blendedShare", () => {
  const T = PRIOR_BLEND_THRESHOLD;

  it("is the prior share with no answers", () => {
    expect(blendedShare({ count: 0, total: 0, prior: 30, priorTotal: 100 })).toBeCloseTo(0.3);
  });

  it("is the real share at and above the threshold", () => {
    expect(blendedShare({ count: 50, total: T, prior: 90, priorTotal: 100 })).toBeCloseTo(0.25);
    expect(blendedShare({ count: 100, total: 1000, prior: 90, priorTotal: 100 })).toBeCloseTo(0.1);
  });

  it("blends linearly in between: alpha = total / T", () => {
    // total = T/2: half real (0.5), half prior (0.1)
    expect(blendedShare({ count: T / 4, total: T / 2, prior: 10, priorTotal: 100 })).toBeCloseTo(0.3);
  });

  it("equals the pseudo-count form (count + (T - total) * p) / T", () => {
    for (const [count, total] of [
      [0, 1],
      [1, 1],
      [3, 17],
      [40, 199],
    ]) {
      const p = 0.07;
      expect(blendedShare({ count, total, prior: 7, priorTotal: 100 })).toBeCloseTo(
        (count + (T - total) * p) / T,
      );
    }
  });

  it("is continuous across the threshold", () => {
    const below = blendedShare({ count: 20, total: T - 1, prior: 50, priorTotal: 100 });
    const at = blendedShare({ count: 20, total: T, prior: 50, priorTotal: 100 });
    expect(Math.abs(below - at)).toBeLessThan(0.01);
  });

  it("first answer of an obscure entity is rare; of a famous one is common", () => {
    expect(tierForShare(blendedShare({ count: 1, total: 1, prior: 1, priorTotal: 1000 }))).toBe(
      "ball-knowledge",
    );
    expect(tierForShare(blendedShare({ count: 1, total: 1, prior: 600, priorTotal: 1000 }))).toBe(
      "tap-in",
    );
  });

  it("handles a zero prior total and custom thresholds", () => {
    expect(blendedShare({ count: 0, total: 0, prior: 0, priorTotal: 0 })).toBe(0);
    expect(blendedShare({ count: 1, total: 2, prior: 0, priorTotal: 1, threshold: 0 })).toBe(0.5);
    expect(blendedShare({ count: 5, total: 2, prior: 0, priorTotal: 1, threshold: 2 })).toBe(1);
  });
});

describe("priorMasses", () => {
  const pop: Record<string, number> = { a: 100, b: 300, c: 0 };

  it("uses (popularity * priorWeight) ^ PRIOR_SHARPNESS", () => {
    const r = priorMasses(
      [
        { entityId: "a", priorWeight: 2 },
        { entityId: "b", priorWeight: 1 },
        { entityId: "c", priorWeight: 1 },
      ],
      (id) => pop[id],
    );
    expect(r.total).toBeCloseTo(200 ** PRIOR_SHARPNESS + 300 ** PRIOR_SHARPNESS);
    expect(r.masses.get("a")).toBeCloseTo(200 ** PRIOR_SHARPNESS);
    expect(r.masses.get("c")).toBe(0);
  });

  it("falls back to priorWeight, then uniform, when popularity is missing", () => {
    expect(priorMasses([{ entityId: "c", priorWeight: 3 }, { entityId: "x", priorWeight: 1 }], () => 0).total).toBe(4);
    const uniform = priorMasses([{ entityId: "c", priorWeight: 0 }, { entityId: "x", priorWeight: 0 }], () => 0);
    expect(uniform.total).toBe(2);
    expect(uniform.masses.get("x")).toBe(1);
  });
});

describe("tierForRank", () => {
  it.each([
    [0, "tap-in"],
    [0.5, "tap-in"],
    [0.6, "header"],
    [0.8, "worldie"],
    [0.9, "hidden-gem"],
    [0.98, "ball-knowledge"],
  ] as const)("rank %f -> %s", (rank, tier) => {
    expect(tierForRank(rank)).toBe(tier);
  });
});

describe("rank-based tiers keep famous answers cheap in big answer sets", () => {
  it("scores the most famous of 88 answers as Tap-in even with a small share", () => {
    // 88 answers with steeply falling popularity (like 'played at a World Cup').
    const answers = Array.from({ length: 88 }, (_, i) => ({ entityId: `c${i}`, priorWeight: 1 }));
    const prior = priorMasses(answers, (id) => 10000 / Math.sqrt(Number(id.slice(1)) + 1));
    const s = new PromptScorer([], prior);
    expect(s.score("c0").share).toBeLessThan(0.2); // would NOT be a Tap-in by raw share
    expect(s.score("c0").tier).toBe("tap-in");
    expect(s.score("c87").tier).toBe("ball-knowledge");
  });
});

describe("PromptScorer", () => {
  const prior = priorMasses(
    [
      { entityId: "messi", priorWeight: 1 },
      { entityId: "bojan", priorWeight: 1 },
    ],
    (id) => (id === "messi" ? 990 : 10),
  );

  it("scores live counts, optionally including the pending answer", () => {
    const s = new PromptScorer(
      [
        { entityId: "messi", count: 900 },
        { entityId: "bojan", count: 100 },
      ],
      prior,
    );
    expect(s.total).toBe(1000);
    // Rank-based: Messi covers the first 90% of answers, Bojan sits in the last 10%.
    expect(s.score("messi").tier).toBe("tap-in");
    expect(s.score("bojan")).toMatchObject({ tier: "hidden-gem", points: 85 });
    expect(s.score("bojan").share).toBeCloseTo(0.1);
    expect(s.score("bojan", 1).share).toBeCloseTo(101 / 1001);
    expect(s.score("nobody").tier).toBe("ball-knowledge");
  });

  it("uses the prior while cold", () => {
    const s = new PromptScorer([], prior);
    expect(s.score("messi", 1).tier).toBe("tap-in");
    expect(s.score("bojan", 1).tier).toBe("ball-knowledge");
  });

  it("lists top answers by count", () => {
    const s = new PromptScorer(
      [
        { entityId: "bojan", count: 1 },
        { entityId: "messi", count: 5 },
        { entityId: "zero", count: 0 },
      ],
      prior,
    );
    expect(s.top(5).map((t) => t.entityId)).toEqual(["messi", "bojan"]);
    expect(s.top(1)).toHaveLength(1);
  });
});
