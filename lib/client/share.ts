import type { PlayResult, PromptResult } from "@/lib/types";
import { MISS_EMOJI, TIER_EMOJI } from "./tiers";

/** One square per prompt, in position order: tier colour, or a black square for a miss. */
export function emojiGrid(results: readonly PromptResult[]): string {
  return [...results]
    .sort((a, b) => a.position - b.position)
    .map((r) => (r.correct && r.tier ? TIER_EMOJI[r.tier] : MISS_EMOJI))
    .join("");
}

/**
 * Spoiler-free share text: no prompts or answers, only the tier grid, score and link.
 *
 *   Ball Knowledge ⚽ 2027-01-01
 *   412 pts · 5/7
 *   🟩🟦🟪🟨⬛🟩🟦
 *   https://example.com
 */
export function buildShareText(result: PlayResult, url: string): string {
  const correct = result.results.filter((r) => r.correct).length;
  const lines = [
    `Ball Knowledge ⚽ ${result.date}`,
    `${result.totalScore} pts · ${correct}/${result.results.length}`,
    emojiGrid(result.results),
  ];
  if (url) lines.push(url);
  return lines.join("\n");
}

export type ShareOutcome = "shared" | "copied" | "failed" | "cancelled";

interface ShareEnv {
  share?: (data: { text?: string; title?: string }) => Promise<void>;
  clipboardWrite?: (text: string) => Promise<void>;
  /** True on touch-first devices, where the native share sheet is preferred. */
  preferNative?: boolean;
}

/** Share via the Web Share API on mobile, otherwise copy to the clipboard. */
export async function shareText(text: string, env: ShareEnv): Promise<ShareOutcome> {
  if (env.preferNative && env.share) {
    try {
      await env.share({ text });
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return "cancelled";
      // Fall through to clipboard.
    }
  }
  if (env.clipboardWrite) {
    try {
      await env.clipboardWrite(text);
      return "copied";
    } catch {
      return "failed";
    }
  }
  return "failed";
}

/** Build a ShareEnv from the browser globals (call only in event handlers). */
export function browserShareEnv(): ShareEnv {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  let preferNative = false;
  try {
    preferNative = window.matchMedia("(pointer: coarse)").matches;
  } catch {
    // ignore
  }
  return {
    share: nav?.share ? (data) => nav.share(data) : undefined,
    clipboardWrite: nav?.clipboard?.writeText ? (t) => nav.clipboard.writeText(t) : undefined,
    preferNative,
  };
}
