/**
 * "The Kick": pitch geometry. Rarity is shown as distance down a portrait pitch.
 *
 * Coordinates are metres on a 68 x 105 pitch. y = 0 is the FAR goal line (top of
 * the screen), y = 105 is the player's own goal line (bottom). Every kick starts
 * on the player's own penalty spot.
 */
import type { Tier } from "@/lib/types";

export const PITCH_W = 68;
export const PITCH_L = 105;
export const HALFWAY_Y = PITCH_L / 2;
export const BOX_DEPTH = 16.5;
export const BOX_WIDTH = 40.32;
export const GOAL_WIDTH = 7.32;
export const GOAL_DEPTH = 2.4;
export const PENALTY_SPOT_DIST = 11;

export interface Point {
  x: number;
  y: number;
}

/** Where every kick is taken from: the player's own penalty spot. */
export const KICK_SPOT: Point = { x: PITCH_W / 2, y: PITCH_L - PENALTY_SPOT_DIST };

/**
 * Points band covered by each tier. Scoring is log-scale
 * (points = clamp(round(100 * (-log10(share) - 0.5) / 2), 5, 100)), so the tier
 * boundaries line up with: tap-in 5–10, worldie 10–40, hidden-gem 40–75,
 * ball-knowledge 75–100. Distance = tier zone + position within the band.
 */
export const TIER_POINTS: Record<Tier, [number, number]> = {
  "tap-in": [5, 10],
  worldie: [10, 40],
  "hidden-gem": [40, 75],
  "ball-knowledge": [75, 100],
};

/** Vertical zone (y from the far goal) each tier lands in, as [nearEnd, farEnd]. */
export const TIER_ZONES: Record<Tier, { from: number; to: number; label: string }> = {
  "tap-in": { from: PITCH_L - BOX_DEPTH, to: HALFWAY_Y + 1.5, label: "Just outside your box" },
  worldie: { from: HALFWAY_Y, to: BOX_DEPTH * 2 + 1.5, label: "Past halfway" },
  "hidden-gem": { from: BOX_DEPTH * 2, to: BOX_DEPTH, label: "Edge of their box" },
  "ball-knowledge": { from: 0, to: -GOAL_DEPTH, label: "Top corner" },
};

/** Infer a tier from points when the server omitted it. */
export function tierFromPoints(points: number): Tier {
  if (points >= TIER_POINTS["ball-knowledge"][0]) return "ball-knowledge";
  if (points >= TIER_POINTS["hidden-gem"][0]) return "hidden-gem";
  if (points >= TIER_POINTS.worldie[0]) return "worldie";
  return "tap-in";
}

/** Deterministic hash -> [0, 1). FNV-1a. */
export function hashUnit(key: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 100000) / 100000;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export interface Landing extends Point {
  tier: Tier;
  /** Metres from the kick spot, rounded. */
  distance: number;
  /** Height above the grass at landing (top corner of the net for Ball Knowledge). */
  endHeight: number;
}

/**
 * Where a correct answer lands. Points push it further down the pitch within the
 * tier's zone; `seed` (e.g. the prompt id) gives a stable sideways spread.
 */
export function landingFor(points: number, tier: Tier | null, seed: string): Landing {
  const t = tier ?? tierFromPoints(points);
  const u = hashUnit(seed, 1);
  const v = hashUnit(seed, 2);
  let x: number;
  let y: number;
  let endHeight = 0;
  if (t === "ball-knowledge") {
    // Top corner, just inside a post.
    x = PITCH_W / 2 + (u < 0.5 ? -1 : 1) * (GOAL_WIDTH / 2 - 0.5);
    y = -1.5; // inside the net (goal depth 2.4m)
    endHeight = 1.1;
  } else {
    const [lo, hi] = TIER_POINTS[t];
    const zone = TIER_ZONES[t];
    const p = clamp01((points - lo) / (hi - lo));
    const inset = 1.5;
    y = lerp(zone.from - inset, zone.to + inset, p) + (v - 0.5) * 2;
    const spread = t === "hidden-gem" ? 13 : t === "worldie" ? 18 : 15;
    x = PITCH_W / 2 + (u - 0.5) * 2 * spread;
  }
  return { x, y, tier: t, distance: Math.round(Math.hypot(x - KICK_SPOT.x, y - KICK_SPOT.y)), endHeight };
}

/**
 * Sideways offset (metres) for the j-th Ball Knowledge marker, so several top-corner
 * goals don't stack on one spot: 0, +5.5, -5.5, +11, -11, ...
 */
export function goalFanOffset(j: number): number {
  return j === 0 ? 0 : (j % 2 === 1 ? 1 : -1) * Math.ceil(j / 2) * 5.5;
}

/** Marker position for a landing (Ball Knowledge markers fan out along the goal line). */
export function markerFor(l: Landing, bkIndex: number): Point {
  return l.tier === "ball-knowledge" ? { x: PITCH_W / 2 + goalFanOffset(bkIndex), y: -1.5 } : { x: l.x, y: l.y };
}

export type MissKind = "scuff" | "flag";

/** A wrong answer: a scuff of a few centimetres, or a shank into the corner flag. */
export function missFor(kind: MissKind, seed: string): Point & { distanceCm: number } {
  if (kind === "flag") {
    const left = hashUnit(seed, 3) < 0.5;
    const x = left ? 1.2 : PITCH_W - 1.2;
    const y = PITCH_L - 1.2;
    return { x, y, distanceCm: Math.round(Math.hypot(x - KICK_SPOT.x, y - KICK_SPOT.y) * 100) };
  }
  const dx = (hashUnit(seed, 4) - 0.5) * 0.3;
  const dy = -0.06 - hashUnit(seed, 5) * 0.1;
  return {
    x: KICK_SPOT.x + dx,
    y: KICK_SPOT.y + dy,
    distanceCm: Math.max(1, Math.round(Math.hypot(dx, dy) * 100)),
  };
}

export interface FlightSample extends Point {
  /** Normalised time 0..1. */
  t: number;
  /** Ground progress 0..1. */
  p: number;
  /** Height above the grass in metres. */
  h: number;
}

/** Ground progress over time: a struck ball decelerates; slow-mo drops speed near the end. */
export function progressAt(t: number, slowMo = false): number {
  const c = clamp01(t);
  if (!slowMo) return 1 - (1 - c) ** 2;
  const knee = 0.5;
  const at = 0.8;
  return c < knee ? at * (1 - (1 - c / knee) ** 1.4) : at + (1 - at) * ((c - knee) / (1 - knee));
}

/** Sample a lofted flight from `from` to `to`. */
export function flightSamples(
  from: Point,
  to: Point,
  opts: { endHeight?: number; slowMo?: boolean; samples?: number } = {},
): FlightSample[] {
  const n = Math.max(2, opts.samples ?? 32);
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const apex = Math.min(28, dist * 0.26);
  const end = opts.endHeight ?? 0;
  const out: FlightSample[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = progressAt(t, opts.slowMo);
    out.push({
      t,
      p,
      x: lerp(from.x, to.x, p),
      y: lerp(from.y, to.y, p),
      h: 4 * apex * p * (1 - p) + end * p,
    });
  }
  return out;
}

/** Flight duration in ms: longer kicks hang in the air longer. */
export function flightDuration(distance: number, slowMo = false): number {
  return Math.round(650 + distance * 13 + (slowMo ? 1100 : 0));
}
