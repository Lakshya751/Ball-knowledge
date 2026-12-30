/**
 * Player kits: generic colour pairs (no club names, crests or logos).
 * The chosen kit tints the ball trail, scoreboard accents and shot-map markers
 * through CSS custom properties on <html>:
 *   --kit-1 (shirt), --kit-2 (trim), --kit-ink (text on --kit-1),
 *   --kit-accent (kit colour that reads on the dark scoreboard).
 */
import { readJson, writeJson } from "./storage";

export type KitPattern = "solid" | "stripes" | "hoops" | "sleeves" | "halves" | "sash";

export interface Kit {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  /** Text colour used on `primary` (numbers on markers, badges). */
  ink: string;
  /** Kit colour used for text/accents on the dark scoreboard. */
  accent: string;
  pattern: KitPattern;
}

/** Background of the scoreboard / dark panels the accent must read on. */
export const SCOREBOARD_BG = "#0b0f14";

export const KITS: readonly Kit[] = [
  { id: "red-white", name: "Red & White", primary: "#d62828", secondary: "#ffffff", ink: "#ffffff", accent: "#ff6b6b", pattern: "sleeves" },
  { id: "sky-blue", name: "Sky Blue", primary: "#6cabdd", secondary: "#ffffff", ink: "#0b1f33", accent: "#8fd0ff", pattern: "solid" },
  { id: "black-white-stripes", name: "Black & White Stripes", primary: "#111111", secondary: "#ffffff", ink: "#ffffff", accent: "#ffffff", pattern: "stripes" },
  { id: "claret-blue", name: "Claret & Blue", primary: "#7a263a", secondary: "#95bfe5", ink: "#ffffff", accent: "#95bfe5", pattern: "sleeves" },
  { id: "royal-blue", name: "Royal Blue", primary: "#1d4ed8", secondary: "#ffffff", ink: "#ffffff", accent: "#7fb0ff", pattern: "solid" },
  { id: "tangerine-black", name: "Tangerine & Black", primary: "#f77f00", secondary: "#111111", ink: "#111111", accent: "#ffa53a", pattern: "halves" },
  { id: "green-white-hoops", name: "Green & White Hoops", primary: "#0f7a3a", secondary: "#ffffff", ink: "#ffffff", accent: "#5be38f", pattern: "hoops" },
  { id: "yellow-navy", name: "Yellow & Navy", primary: "#ffd400", secondary: "#0a2240", ink: "#0a2240", accent: "#ffd400", pattern: "solid" },
  { id: "purple-lilac", name: "Purple & Lilac", primary: "#6d28d9", secondary: "#e9d5ff", ink: "#ffffff", accent: "#c4a1ff", pattern: "sash" },
  { id: "pink-black", name: "Pink & Black", primary: "#ff4f9a", secondary: "#111111", ink: "#111111", accent: "#ff7ab6", pattern: "stripes" },
];

export const DEFAULT_KIT_ID = "red-white";
const KEY = "bk:kit";

export function kitById(id: string | null | undefined): Kit {
  return KITS.find((k) => k.id === id) ?? KITS.find((k) => k.id === DEFAULT_KIT_ID)!;
}

/** Stored kit id, or null if the player has never picked one (first visit). */
export function loadKitId(): string | null {
  const id = readJson<string>(KEY);
  return id && KITS.some((k) => k.id === id) ? id : null;
}

export function saveKitId(id: string): void {
  writeJson(KEY, id);
}

/** CSS custom properties for a kit. */
export function kitVars(kit: Kit): Record<string, string> {
  return {
    "--kit-1": kit.primary,
    "--kit-2": kit.secondary,
    "--kit-ink": kit.ink,
    "--kit-accent": kit.accent,
  };
}

export const KIT_CHANGE_EVENT = "bk:kit-change";

/** Apply a kit to <html> and tell listeners. Browser only. */
export function applyKit(kit: Kit): void {
  try {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(kitVars(kit))) root.style.setProperty(k, v);
    root.dataset.kit = kit.id;
    window.dispatchEvent(new CustomEvent(KIT_CHANGE_EVENT, { detail: kit.id }));
  } catch {
    // ignore
  }
}

// --- WCAG contrast helpers (used by tests to keep every kit accessible) -----

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, "$1$1") : h, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
