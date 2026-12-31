"use client";

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type { Tier } from "@/lib/types";
import {
  KICK_SPOT,
  flightDuration,
  flightSamples,
  landingFor,
  missFor,
  progressAt,
  type Landing,
  type Point,
} from "@/lib/client/pitch";
import { Ball } from "../pitch/Ball";
import { PitchSvg } from "../pitch/PitchSvg";

/** World shown by the camera, in metres (lots of grass around so edges never show). */
const WORLD = { x: -3, y: -60, w: 74, h: 225 };
/** How much wider than the screen the pitch is drawn (so the camera has somewhere to go). */
const ZOOM = 1.45;
/** Where on screen (fraction of height) the camera keeps the ball. */
const FOCUS = 0.5;
/** Screen lift per metre of ball height (fake perspective). */
const LIFT = 0.55;
const GHOSTS = 3;

export interface KickMarker {
  n: number;
  x: number;
  y: number;
  tier: Tier;
}

export interface KickHandle {
  /** Kick a correct answer; resolves when the ball has landed. */
  kick(opts: { points: number; tier: Tier | null; seed: string; onLand?: (landing: Landing) => void }): Promise<Landing>;
  /** A wrong answer: scuff, corner-flag shank, or a nervous hop on the spot. */
  miss(kind: "scuff" | "flag" | "hop", seed: string): Promise<void>;
  /** Ball back on the spot and camera back to your end. */
  reset(): void;
}

interface Geom {
  w: number;
  h: number;
  k: number;
  offX: number;
  ball: number;
}

const reducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

const CONFETTI_COLORS = ["var(--kit-1)", "var(--kit-2)", "#ffd23f", "#3ec5f0", "#f15bb5", "#9b5de5", "#ffffff"];

interface ConfettiBit {
  id: number;
  dx: number;
  dy: number;
  rot: number;
  color: string;
  delay: number;
}

export function KickStage({
  handleRef,
  readoutRef,
  markers,
}: {
  handleRef: RefObject<KickHandle | null>;
  readoutRef: RefObject<HTMLElement | null>;
  markers: KickMarker[];
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<HTMLDivElement>(null);
  const hopRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const ghostRefs = useRef<Array<HTMLDivElement | null>>([]);
  const netRef = useRef<SVGGElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [confetti, setConfetti] = useState<ConfettiBit[]>([]);
  const [celebrate, setCelebrate] = useState(false);

  const geom = useRef<Geom | null>(null);
  const running = useRef<Animation[]>([]);
  const ballAt = useRef<Point>(KICK_SPOT);
  const camAt = useRef<number>(KICK_SPOT.y);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  // --- Measure the stage -------------------------------------------------------
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const g: Geom | null = size
    ? (() => {
        const ww = Math.min(size.w, 520) * ZOOM;
        const k = ww / WORLD.w;
        return { w: size.w, h: size.h, k, offX: (size.w - ww) / 2, ball: Math.round(Math.max(22, Math.min(34, k * 2.4))) };
      })()
    : null;

  // --- Transform helpers -------------------------------------------------------
  const px = (gg: Geom, p: Point) => ({ x: (p.x - WORLD.x) * gg.k, y: (p.y - WORLD.y) * gg.k });
  const ballT = (gg: Geom, p: Point, h: number, scale: number) => {
    const q = px(gg, p);
    return `translate3d(${q.x - gg.ball / 2}px, ${q.y - gg.ball / 2 - h * gg.k * LIFT}px, 0) scale(${scale})`;
  };
  const shadowT = (gg: Geom, p: Point, h: number) => {
    const q = px(gg, p);
    const sw = gg.ball * 1.1;
    const sh = gg.ball * 0.45;
    return `translate3d(${q.x - sw / 2}px, ${q.y - sh / 2 + gg.ball * 0.35}px, 0) scale(${1 - Math.min(0.55, h * 0.03)})`;
  };
  const camT = (gg: Geom, focusY: number) => {
    const q = px(gg, { x: 0, y: focusY });
    return `translate3d(${gg.offX}px, ${gg.h * FOCUS - q.y}px, 0)`;
  };

  function settle(a: Animation) {
    running.current.push(a);
    return a.finished.then(
      () => {
        try {
          a.commitStyles();
        } catch {
          // element may be gone
        }
        a.cancel();
        running.current = running.current.filter((x) => x !== a);
      },
      () => undefined,
    );
  }

  function stopAll() {
    for (const a of running.current) {
      try {
        a.commitStyles();
      } catch {
        // ignore
      }
      a.cancel();
    }
    running.current = [];
  }

  function placeAll(gg: Geom, p: Point, h = 0, focusY = camAt.current) {
    if (ballRef.current) ballRef.current.style.transform = ballT(gg, p, h, 1);
    if (shadowRef.current) shadowRef.current.style.transform = shadowT(gg, p, h);
    for (const gh of ghostRefs.current) {
      if (gh) {
        gh.style.transform = ballT(gg, p, h, 0.7);
        gh.style.opacity = "0";
      }
    }
    if (worldRef.current) worldRef.current.style.transform = camT(gg, focusY);
    ballAt.current = p;
    camAt.current = focusY;
  }

  function setReadout(text: string) {
    if (readoutRef.current) readoutRef.current.textContent = text;
  }

  function countUp(duration: number, total: number, slow: boolean, unit: (n: number) => string) {
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / duration);
      setReadout(unit(total * progressAt(t, slow)));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function later(ms: number, fn: () => void) {
    timers.current.push(setTimeout(fn, ms));
  }

  function squash(duration = 220) {
    innerRef.current?.animate(
      [
        { transform: "scale(1, 1)" },
        { transform: "scale(1.35, 0.65)", offset: 0.3 },
        { transform: "scale(0.85, 1.2)", offset: 0.7 },
        { transform: "scale(1, 1)" },
      ],
      { duration, easing: "ease-out" },
    );
  }

  /** Spin the ball (separate element so hops/squash stay upright). */
  function spin(deg: number, duration: number, easing = "ease-out") {
    // Whole turns of the panel pattern (72°) so the reset at the end is invisible.
    const turns = Math.round(deg / 72) * 72 || 72;
    spinRef.current?.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${turns}deg)` }], { duration, easing });
  }

  function bounce(gg: Geom, height = 0.9) {
    squash(200);
    return hopRef.current
      ? settle(
          hopRef.current.animate(
            [
              { transform: "translateY(0)" },
              { transform: `translateY(${-gg.ball * height}px)`, offset: 0.35 },
              { transform: "translateY(0)", offset: 0.62 },
              { transform: `translateY(${-gg.ball * height * 0.3}px)`, offset: 0.8 },
              { transform: "translateY(0)" },
            ],
            { duration: 560, easing: "ease-out" },
          ),
        )
      : Promise.resolve();
  }

  function fly(gg: Geom, to: Point, opts: { endHeight?: number; slowMo?: boolean; spin: number; duration: number; follow: boolean }) {
    const from = ballAt.current;
    const samples = flightSamples(from, to, { endHeight: opts.endHeight, slowMo: opts.slowMo, samples: 40 });
    const timing: KeyframeAnimationOptions = { duration: opts.duration, easing: "linear", fill: "forwards" };
    const ballKf = samples.map((s) => ({ transform: ballT(gg, s, s.h, 1 + Math.min(0.9, s.h * 0.035)) }));
    const shadowKf = samples.map((s) => ({ transform: shadowT(gg, s, s.h), opacity: 0.9 - Math.min(0.6, s.h * 0.03) }));
    const jobs: Promise<void>[] = [];
    if (ballRef.current) jobs.push(settle(ballRef.current.animate(ballKf, timing)));
    spin(opts.spin, opts.duration, "cubic-bezier(0.2, 0.7, 0.4, 1)");
    if (shadowRef.current) jobs.push(settle(shadowRef.current.animate(shadowKf, timing)));
    ghostRefs.current.forEach((gh, i) => {
      if (!gh) return;
      const alpha = 0.5 - i * 0.14;
      const kf = samples.map((s, j) => ({
        transform: ballT(gg, s, s.h, (0.75 - i * 0.12) * (1 + Math.min(0.9, s.h * 0.035))),
        opacity: j === samples.length - 1 ? 0 : alpha,
      }));
      jobs.push(settle(gh.animate(kf, { ...timing, delay: 40 * (i + 1) })));
    });
    if (opts.follow && worldRef.current) {
      const camKf = samples.map((s) => ({ transform: camT(gg, Math.max(-6, s.y - s.h * LIFT * 0.6)) }));
      jobs.push(settle(worldRef.current.animate(camKf, timing)));
      const last = samples[samples.length - 1];
      camAt.current = Math.max(-6, last.y - last.h * LIFT * 0.6);
    }
    ballAt.current = to;
    return Promise.all(jobs).then(() => undefined);
  }

  function celebrateBig() {
    netRef.current?.classList.remove("bk-ripple");
    // Force reflow so the ripple restarts.
    void netRef.current?.getBoundingClientRect();
    netRef.current?.classList.add("bk-ripple");
    flashRef.current?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration: 700, easing: "ease-out" });
    stageRef.current?.animate(
      [
        { transform: "translate(0,0)" },
        { transform: "translate(-9px, 5px)" },
        { transform: "translate(8px, -6px)" },
        { transform: "translate(-6px, -3px)" },
        { transform: "translate(5px, 4px)" },
        { transform: "translate(0,0)" },
      ],
      { duration: 520, easing: "ease-out" },
    );
    try {
      navigator.vibrate?.([40, 60, 90]);
    } catch {
      // ignore
    }
    const bits: ConfettiBit[] = Array.from({ length: 48 }, (_, i) => {
      const angle = Math.random() * Math.PI * 2;
      const dist = 120 + Math.random() * 260;
      return {
        id: Date.now() + i,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist * 0.7 + 260,
        rot: Math.random() * 900 - 450,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        delay: Math.random() * 180,
      };
    });
    setConfetti(bits);
    setCelebrate(true);
    later(2400, () => {
      setConfetti([]);
      setCelebrate(false);
      netRef.current?.classList.remove("bk-ripple");
    });
  }

  // Place sprites whenever the stage size changes.
  useLayoutEffect(() => {
    if (!g) return;
    geom.current = g;
    stopAll();
    placeAll(g, ballAt.current, 0, camAt.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  useImperativeHandle(handleRef, () => ({
    async kick({ points, tier, seed, onLand }) {
      const gg = geom.current;
      const landing = landingFor(points, tier, seed);
      if (!gg) return landing;
      stopAll();
      placeAll(gg, KICK_SPOT, 0, KICK_SPOT.y);
      const big = landing.tier === "ball-knowledge";
      if (reducedMotion()) {
        placeAll(gg, landing, landing.endHeight, Math.max(-6, landing.y));
        setReadout(`${landing.distance}m`);
        onLand?.(landing);
        if (big) {
          setCelebrate(true);
          later(2400, () => setCelebrate(false));
        }
        return landing;
      }
      const duration = flightDuration(landing.distance, big);
      squash();
      try {
        navigator.vibrate?.(15);
      } catch {
        // ignore
      }
      countUp(duration, landing.distance, big, (n) => `${Math.round(n)}m`);
      await fly(gg, landing, { endHeight: landing.endHeight, slowMo: big, spin: landing.distance * 14, duration, follow: true });
      setReadout(`${landing.distance}m`);
      onLand?.(landing);
      if (big) {
        celebrateBig();
        await bounce(gg, 0.25);
      } else {
        await bounce(gg);
      }
      return landing;
    },

    async miss(kind, seed) {
      const gg = geom.current;
      if (!gg) return;
      stopAll();
      placeAll(gg, KICK_SPOT, 0, KICK_SPOT.y);
      const reduced = reducedMotion();
      if (kind === "hop") {
        setReadout("0m");
        if (!reduced) await bounce(gg, 0.6);
        return;
      }
      const target = missFor(kind, seed);
      const label = (cm: number) => (cm < 100 ? `${Math.round(cm)}cm` : `${Math.round(cm / 100)}m`);
      if (reduced) {
        placeAll(gg, target, 0, KICK_SPOT.y);
        setReadout(label(target.distanceCm));
        return;
      }
      if (kind === "scuff") {
        const duration = 650;
        countUp(duration, target.distanceCm, false, label);
        if (ballRef.current) {
          spin(35, duration);
          const kf = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
            transform: ballT(
              gg,
              { x: KICK_SPOT.x + (target.x - KICK_SPOT.x) * t, y: KICK_SPOT.y + (target.y - KICK_SPOT.y) * t },
              0,
              1,
            ),
          }));
          await settle(ballRef.current.animate(kf, { duration, easing: "ease-out", fill: "forwards" }));
        }
        ballAt.current = target;
        if (shadowRef.current) shadowRef.current.style.transform = shadowT(gg, target, 0);
        return;
      }
      // Shank into the corner flag, then a sad little rebound.
      const duration = 900;
      countUp(duration, target.distanceCm, false, label);
      await fly(gg, target, { spin: -500, duration, follow: true, endHeight: 0.8 });
      const rebound = { x: target.x + (KICK_SPOT.x - target.x) * 0.06, y: target.y - 1.2 };
      await fly(gg, rebound, { spin: 120, duration: 380, follow: false });
    },

    reset() {
      const gg = geom.current;
      if (!gg) return;
      const from = camAt.current;
      stopAll();
      placeAll(gg, KICK_SPOT, 0, KICK_SPOT.y);
      setReadout("");
      if (!reducedMotion() && worldRef.current && Math.abs(from - KICK_SPOT.y) > 1) {
        settle(
          worldRef.current.animate([{ transform: camT(gg, from) }, { transform: camT(gg, KICK_SPOT.y) }], {
            duration: 650,
            easing: "cubic-bezier(0.5, 0, 0.2, 1)",
          }),
        );
      }
    },
  }));

  const markerSize = g ? Math.round(Math.max(20, Math.min(28, g.k * 2.4))) : 24;

  return (
    <>
      <div ref={stageRef} className="bk-stage bk-stripes" aria-hidden="true">
        {g ? (
          <div ref={worldRef} className="bk-world" style={{ width: WORLD.w * g.k, height: WORLD.h * g.k }}>
            <PitchSvg
              viewBox={WORLD}
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              netRef={netRef}
            />
            {markers.map((m) => {
              const q = px(g, m);
              return (
                <div
                  key={m.n}
                  className="bk-marker absolute"
                  data-tier={m.tier}
                  style={{
                    left: q.x - markerSize / 2,
                    top: q.y - markerSize / 2,
                    width: markerSize,
                    height: markerSize,
                    fontSize: markerSize * 0.5,
                    boxShadow: `0 0 0 3px var(--tier-${m.tier})`,
                  }}
                >
                  {m.n}
                </div>
              );
            })}
            <div ref={shadowRef} className="bk-sprite bk-ball-shadow" style={{ width: g.ball * 1.1, height: g.ball * 0.45 }} />
            {Array.from({ length: GHOSTS }, (_, i) => (
              <div
                key={i}
                ref={(el) => {
                  ghostRefs.current[i] = el;
                }}
                className="bk-sprite bk-ghost"
                style={{ width: g.ball, height: g.ball, opacity: 0 }}
              />
            ))}
            <div ref={ballRef} className="bk-sprite" style={{ width: g.ball, height: g.ball }}>
              <div ref={hopRef}>
                <div ref={innerRef} style={{ transformOrigin: "50% 100%" }}>
                  <div ref={spinRef}>
                    <Ball size={g.ball} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}
        <div className="bk-flood" />
      </div>
      <div ref={flashRef} className="bk-flash" aria-hidden="true" />
      {confetti.length > 0 ? (
        <div className="bk-confetti" aria-hidden="true">
          {confetti.map((c) => (
            <i
              key={c.id}
              style={
                {
                  background: c.color,
                  animationDelay: `${c.delay}ms`,
                  "--dx": `${c.dx}px`,
                  "--dy": `${c.dy}px`,
                  "--rot": `${c.rot}deg`,
                } as CSSProperties
              }
            />
          ))}
        </div>
      ) : null}
      {celebrate ? (
        <div className="bk-celebrate" aria-hidden="true">
          <p className="bk-display bk-outline text-5xl">GOOOAL!</p>
          <p className="bk-display bk-outline mt-1 text-2xl">Ball Knowledge 🧠</p>
        </div>
      ) : null}
    </>
  );
}
