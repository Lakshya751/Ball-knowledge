import { TIERS, type PlayResult, type PromptResult } from "@/lib/types";
import { commentaryFor } from "./commentary";
import { MISS_EMOJI, TIER_EMOJI } from "./tiers";

/** Max share length (fits a single tweet). */
export const SHARE_MAX_LENGTH = 280;

const byPosition = (results: readonly PromptResult[]) => [...results].sort((a, b) => a.position - b.position);

/** One pitch emoji per kick, in position order: tier emoji, or ❌ for a miss. */
export function kickLine(results: readonly PromptResult[]): string {
  return byPosition(results)
    .map((r) => (r.correct && r.tier ? TIER_EMOJI[r.tier] : MISS_EMOJI))
    .join("");
}

/** "Rare goals" = Hidden Gem + Ball Knowledge answers. */
export function rareGoals(results: readonly PromptResult[]): number {
  return results.filter((r) => r.correct && (r.tier === "hidden-gem" || r.tier === "ball-knowledge")).length;
}

/** The day's best kick: highest tier, then most points, then earliest. */
export function bestKick(results: readonly PromptResult[]): PromptResult | null {
  const hits = byPosition(results).filter((r) => r.correct && r.tier);
  if (hits.length === 0) return null;
  return hits.reduce((best, r) => {
    const tb = TIERS.indexOf(best.tier!);
    const tr = TIERS.indexOf(r.tier!);
    return tr > tb || (tr === tb && r.points > best.points) ? r : best;
  });
}

/** Commentary line for the match report: the best kick's caption (or a miss line). */
export function reportCommentary(result: PlayResult): string {
  const best = bestKick(result.results);
  return best
    ? commentaryFor(best.tier!, { date: result.date, position: best.position, attempt: 0 })
    : commentaryFor("wrong", { date: result.date, position: 0, attempt: 0 });
}

/**
 * Spoiler-free match report (no prompts or answers):
 *
 *   Ball Knowledge FC 2–0 2027-01-01
 *   🏟️ 312 pts · 6/7 on target
 *   👟🚀💎🥅❌👟🚀
 *   🎙️ "TOP BINS! The net is still shaking!"
 *   https://example.com
 */
export function buildShareText(result: PlayResult, url: string): string {
  const onTarget = result.results.filter((r) => r.correct).length;
  const lines = [
    `Ball Knowledge FC ${rareGoals(result.results)}–0 ${result.date}`,
    `🏟️ ${result.totalScore} pts · ${onTarget}/${result.results.length} on target`,
    kickLine(result.results),
    `🎙️ "${reportCommentary(result)}"`,
  ];
  if (url) lines.push(url);
  let text = lines.join("\n");
  if (text.length > SHARE_MAX_LENGTH) {
    // Drop the commentary line rather than truncate the link.
    text = lines.filter((_, i) => i !== 3).join("\n");
  }
  return text;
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
