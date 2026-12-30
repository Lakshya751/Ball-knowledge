import { describe, expect, it } from "vitest";
import { TIERS } from "@/lib/types";
import { COMMENTARY, commentaryFor, type CommentaryOutcome } from "@/lib/client/commentary";
import { KITS, SCOREBOARD_BG, contrastRatio, kitById, DEFAULT_KIT_ID } from "@/lib/client/kits";
import {
  KICK_SPOT,
  PITCH_W,
  TIER_POINTS,
  TIER_ZONES,
  flightSamples,
  landingFor,
  missFor,
  progressAt,
  tierFromPoints,
} from "@/lib/client/pitch";

describe("pitch geometry (rarity = distance)", () => {
  it("point bands match the log-scale tiers", () => {
    expect(TIER_POINTS["tap-in"][1]).toBe(10);
    expect(TIER_POINTS.worldie).toEqual([10, 40]);
    expect(TIER_POINTS["hidden-gem"]).toEqual([40, 75]);
    expect(TIER_POINTS["ball-knowledge"]).toEqual([75, 100]);
    expect(tierFromPoints(5)).toBe("tap-in");
    expect(tierFromPoints(25)).toBe("worldie");
    expect(tierFromPoints(60)).toBe("hidden-gem");
    expect(tierFromPoints(80)).toBe("ball-knowledge");
  });

  it("lands each tier in its zone and further for rarer tiers", () => {
    const dist = TIERS.map((t) => landingFor(TIER_POINTS[t][0] + 1, t, "seed").distance);
    for (let i = 1; i < dist.length; i++) expect(dist[i]).toBeGreaterThan(dist[i - 1]);

    for (const t of TIERS.filter((x) => x !== "ball-knowledge")) {
      for (const pts of [TIER_POINTS[t][0], (TIER_POINTS[t][0] + TIER_POINTS[t][1]) / 2, TIER_POINTS[t][1]]) {
        for (const seed of ["a", "b", "c", "prompt-x"]) {
          const l = landingFor(pts, t, seed);
          expect(l.y).toBeLessThanOrEqual(TIER_ZONES[t].from + 0.01);
          expect(l.y).toBeGreaterThanOrEqual(TIER_ZONES[t].to - 0.01);
          expect(l.x).toBeGreaterThan(0);
          expect(l.x).toBeLessThan(PITCH_W);
        }
      }
    }
  });

  it("goes further within a tier as points rise", () => {
    expect(landingFor(38, "worldie", "s").y).toBeLessThan(landingFor(12, "worldie", "s").y);
  });

  it("puts Ball Knowledge in the far goal's top corner", () => {
    const l = landingFor(90, "ball-knowledge", "seed");
    expect(l.y).toBeLessThan(0);
    expect(Math.abs(l.x - PITCH_W / 2)).toBeGreaterThan(2.5);
    expect(l.endHeight).toBeGreaterThan(0);
    expect(l.distance).toBeGreaterThan(90);
  });

  it("is deterministic per seed and infers a missing tier", () => {
    expect(landingFor(30, "worldie", "p1")).toEqual(landingFor(30, "worldie", "p1"));
    expect(landingFor(30, null, "p1").tier).toBe("worldie");
  });

  it("scuffs a few centimetres or shanks into a corner flag", () => {
    const s = missFor("scuff", "x");
    expect(s.distanceCm).toBeLessThan(30);
    const f = missFor("flag", "x");
    expect(f.y).toBeGreaterThan(KICK_SPOT.y);
  });

  it("samples a lofted flight that starts and ends on target", () => {
    const to = landingFor(50, "hidden-gem", "s");
    const s = flightSamples(KICK_SPOT, to, { samples: 20 });
    expect(s[0]).toMatchObject({ x: KICK_SPOT.x, y: KICK_SPOT.y, h: 0 });
    expect(s.at(-1)!.x).toBeCloseTo(to.x);
    expect(s.at(-1)!.y).toBeCloseTo(to.y);
    expect(Math.max(...s.map((p) => p.h))).toBeGreaterThan(5);
    expect(progressAt(1, true)).toBeCloseTo(1);
    // Slow-mo: covers 80% of the ground in the first half, then crawls into the net.
    expect(progressAt(0.5, true)).toBeCloseTo(0.8);
    expect(progressAt(0.75, true)).toBeCloseTo(0.9);
  });
});

describe("commentary", () => {
  const outcomes: CommentaryOutcome[] = [...TIERS, "wrong", "ambiguous", "already-used", "time-up"];

  it("has 8–12 unique lines for every outcome", () => {
    for (const o of outcomes) {
      const lines = COMMENTARY[o];
      expect(lines.length).toBeGreaterThanOrEqual(8);
      expect(lines.length).toBeLessThanOrEqual(12);
      expect(new Set(lines).size).toBe(lines.length);
      for (const l of lines) expect(l.length).toBeLessThanOrEqual(80);
    }
  });

  it("is deterministic and varies between prompts", () => {
    const seed = { date: "2027-01-01", position: 3, attempt: 0 };
    for (const o of outcomes) {
      expect(commentaryFor(o, seed)).toBe(commentaryFor(o, { ...seed }));
      expect(COMMENTARY[o]).toContain(commentaryFor(o, seed));
    }
    const picks = new Set([1, 2, 3, 4, 5, 6, 7].map((position) => commentaryFor("worldie", { ...seed, position })));
    expect(picks.size).toBeGreaterThan(2);
  });
});

describe("kits", () => {
  it("offers ~10 generic kits with a valid default", () => {
    expect(KITS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(KITS.map((k) => k.id)).size).toBe(KITS.length);
    expect(kitById(null).id).toBe(DEFAULT_KIT_ID);
    expect(kitById("nope").id).toBe(DEFAULT_KIT_ID);
  });

  it("keeps text readable for every kit", () => {
    for (const k of KITS) {
      // Numbers on markers / badges (ink on shirt colour).
      expect(contrastRatio(k.ink, k.primary), `${k.name} ink`).toBeGreaterThanOrEqual(4.5);
      // Accent text on the dark scoreboard.
      expect(contrastRatio(k.accent, SCOREBOARD_BG), `${k.name} accent`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
