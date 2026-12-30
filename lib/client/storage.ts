/**
 * Tiny localStorage wrapper. Storage can be missing or throw (private mode,
 * blocked site data, SSR), so every access is guarded and failures are silent.
 * Only used for conveniences; the server is the source of truth.
 */
import type { IsoDate, PlayResult } from "@/lib/types";

function store(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readJson<T>(key: string): T | null {
  try {
    const raw = store()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    store()?.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function removeKey(key: string): void {
  try {
    store()?.removeItem(key);
  } catch {
    // ignore
  }
}

const resultKey = (date: IsoDate) => `bk:result:${date}`;
const progressKey = (date: IsoDate) => `bk:progress:${date}`;

export const saveResult = (r: PlayResult) => writeJson(resultKey(r.date), r);
export const loadResult = (date: IsoDate) => readJson<PlayResult>(resultKey(date));

/** Best-effort local progress through today's 7, so a reload resumes at the right prompt. */
export interface LocalProgress {
  playId: string;
  /** Index (0-based) of the prompt the player is on. */
  index: number;
  /** Prompts skipped on this device (skips never reach the server). */
  skipped?: string[];
}

export const saveProgress = (date: IsoDate, p: LocalProgress) => writeJson(progressKey(date), p);
export const loadProgress = (date: IsoDate) => readJson<LocalProgress>(progressKey(date));
export const clearProgress = (date: IsoDate) => removeKey(progressKey(date));
