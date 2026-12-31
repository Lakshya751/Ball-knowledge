/**
 * Match-day sound effects, synthesised with Web Audio (no audio files, nothing
 * to license or download). Muted by default; the header toggle turns it on and
 * the choice is remembered on this device ("bk:sound").
 *
 * Every function is a silent no-op when sound is off, when Web Audio is missing
 * (SSR, old browsers) or when anything throws. Sound must never break the game.
 */
import type { Tier } from "@/lib/types";
import { readJson, writeJson } from "./storage";

export const SOUND_KEY = "bk:sound";
export const SOUND_EVENT = "bk:sound-change";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabledCache: boolean | null = null;

export function soundEnabled(): boolean {
  if (enabledCache === null) enabledCache = readJson<boolean>(SOUND_KEY) === true;
  return enabledCache;
}

/** Turn sound on/off. Call from a click handler so the browser lets audio start. */
export function setSoundEnabled(on: boolean): void {
  enabledCache = on;
  writeJson(SOUND_KEY, on);
  if (on) {
    audio();
    pop();
  }
  try {
    window.dispatchEvent(new Event(SOUND_EVENT));
  } catch {
    // ignore
  }
}

function audio(): AudioContext | null {
  if (!soundEnabled()) return null;
  try {
    if (!ctx) {
      const AC: typeof AudioContext | undefined =
        typeof window === "undefined"
          ? undefined
          : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise) return noise;
  const len = ac.sampleRate * 2;
  noise = ac.createBuffer(1, len, ac.sampleRate);
  const data = noise.getChannelData(0);
  // Slightly "pink" noise: crowds sound warmer than white noise.
  let b = 0;
  for (let i = 0; i < len; i++) {
    b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
    data[i] = b * 6 + (Math.random() * 2 - 1) * 0.25;
  }
  return noise;
}

/** Gain envelope helper: 0 → peak over `attack`, hold, then release to silence. */
function env(g: GainNode, t0: number, peak: number, attack: number, hold: number, release: number) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.setValueAtTime(peak, t0 + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
}

function safe(fn: (ac: AudioContext, out: AudioNode) => void) {
  const ac = audio();
  if (!ac || !master) return;
  try {
    fn(ac, master);
  } catch {
    // ignore
  }
}

/** Referee's whistle: a pea whistle is a high tone with a fast warble. `long` for full time. */
export function whistle(blasts: 1 | 2 | 3 = 1, long = false) {
  safe((ac, out) => {
    let t = ac.currentTime + 0.02;
    for (let b = 0; b < blasts; b++) {
      const dur = long && b === blasts - 1 ? 0.9 : 0.28;
      const osc = ac.createOscillator();
      osc.type = "sine";
      osc.frequency.value = 2650;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 38;
      const depth = ac.createGain();
      depth.gain.value = 110;
      lfo.connect(depth).connect(osc.frequency);
      const g = ac.createGain();
      env(g, t, 0.22, 0.015, dur, 0.06);
      osc.connect(g).connect(out);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + dur + 0.1);
      lfo.stop(t + dur + 0.1);
      t += dur + 0.12;
    }
  });
}

/** Boot on leather: a pitch-dropping thump plus a short slap of noise. */
export function kick(power = 1) {
  safe((ac, out) => {
    const t = ac.currentTime + 0.005;
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(170, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.14);
    const g = ac.createGain();
    env(g, t, 0.9 * power, 0.004, 0.02, 0.16);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.25);

    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac);
    const hp = ac.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const ng = ac.createGain();
    env(ng, t, 0.35 * power, 0.002, 0.005, 0.05);
    src.connect(hp).connect(ng).connect(out);
    src.start(t, Math.random());
    src.stop(t + 0.08);
  });
}

/** How loud and long the crowd reacts to each tier. */
const ROAR: Record<Tier, { peak: number; hold: number; release: number; bright: number }> = {
  "tap-in": { peak: 0.12, hold: 0.25, release: 0.6, bright: 700 },
  header: { peak: 0.18, hold: 0.4, release: 0.8, bright: 850 },
  worldie: { peak: 0.26, hold: 0.6, release: 1.0, bright: 1000 },
  "hidden-gem": { peak: 0.34, hold: 0.9, release: 1.3, bright: 1150 },
  "ball-knowledge": { peak: 0.45, hold: 1.6, release: 1.8, bright: 1300 },
};

/** The crowd goes up: bigger and longer the rarer the answer. */
export function crowd(tier: Tier) {
  safe((ac, out) => {
    const r = ROAR[tier];
    const t = ac.currentTime + 0.01;
    const total = 0.12 + r.hold + r.release;
    // Two bands of noise: the low rumble of the stand and the brighter cheer on top.
    for (const [freq, q, share] of [
      [380, 0.6, 0.7],
      [r.bright, 1.1, 0.55],
    ] as const) {
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac);
      src.loop = true;
      const bp = ac.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(freq * 0.8, t);
      bp.frequency.linearRampToValueAtTime(freq, t + 0.3);
      bp.Q.value = q;
      const g = ac.createGain();
      env(g, t, r.peak * share, 0.12, r.hold, r.release);
      src.connect(bp).connect(g).connect(out);
      src.start(t, Math.random());
      src.stop(t + total + 0.1);
    }
    if (tier === "ball-knowledge") {
      // Horns in the away end.
      for (const [f, d] of [
        [233, 0.1],
        [311, 0.5],
      ] as const) {
        const o = ac.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        const lp = ac.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1400;
        const g = ac.createGain();
        env(g, t + d, 0.05, 0.05, 0.5, 0.3);
        o.connect(lp).connect(g).connect(out);
        o.start(t + d);
        o.stop(t + d + 1);
      }
    }
  });
}

/** The groan of a near miss: a falling "ooooh". */
export function groan() {
  safe((ac, out) => {
    const t = ac.currentTime + 0.01;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac);
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(620, t);
    bp.frequency.exponentialRampToValueAtTime(260, t + 0.9);
    const g = ac.createGain();
    env(g, t, 0.22, 0.08, 0.35, 0.5);
    src.connect(bp).connect(g).connect(out);
    src.start(t, Math.random());
    src.stop(t + 1.1);
  });
}

/** Clock tick for the last seconds. `final` = the last second, a touch higher. */
export function tick(final = false) {
  safe((ac, out) => {
    const t = ac.currentTime + 0.005;
    const o = ac.createOscillator();
    o.type = "square";
    o.frequency.value = final ? 1320 : 990;
    const g = ac.createGain();
    env(g, t, 0.06, 0.002, 0.02, 0.04);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.08);
  });
}

/** Small UI blip (sound switched on, buttons). */
export function pop() {
  safe((ac, out) => {
    const t = ac.currentTime + 0.005;
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(1040, t + 0.08);
    const g = ac.createGain();
    env(g, t, 0.15, 0.005, 0.03, 0.08);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.15);
  });
}
