import { describe, expect, it, vi } from "vitest";
import type { PlayResult, PromptResult, Tier } from "@/lib/types";
import { COMMENTARY } from "@/lib/client/commentary";
import {
  SHARE_MAX_LENGTH,
  bestKick,
  buildShareText,
  kickLine,
  rareGoals,
  reportCommentary,
  shareText,
} from "@/lib/client/share";

function row(position: number, tier: Tier | null, points = 0): PromptResult {
  return {
    promptId: `p${position}`,
    position,
    text: `Prompt ${position}`,
    correct: tier !== null,
    canonicalName: tier ? `Answer ${position}` : null,
    points,
    tier,
    share: tier ? 0.1 : null,
  };
}

const result: PlayResult = {
  playId: "play",
  date: "2027-01-01",
  totalScore: 312,
  final: false,
  results: [
    row(3, "hidden-gem", 60),
    row(1, "tap-in", 8),
    row(2, "worldie", 30),
    row(4, "ball-knowledge", 92),
    row(5, null),
    row(6, "tap-in", 9),
    row(7, "ball-knowledge", 100),
  ],
};

describe("match report share text", () => {
  it("codes each kick by tier in position order", () => {
    expect(kickLine(result.results)).toBe("👟🚀💎🥅❌👟🥅");
  });

  it("counts Hidden Gem + Ball Knowledge as rare goals", () => {
    expect(rareGoals(result.results)).toBe(3);
    expect(rareGoals([row(1, "tap-in", 5), row(2, null)])).toBe(0);
  });

  it("picks the best kick by tier, then points", () => {
    expect(bestKick(result.results)?.position).toBe(7);
    expect(bestKick([row(1, null)])).toBeNull();
  });

  it("builds the match report with no spoilers", () => {
    const text = buildShareText(result, "https://ballknowledge.example");
    const lines = text.split("\n");
    expect(lines[0]).toBe("Ball Knowledge FC 3–0 2027-01-01");
    expect(lines[1]).toBe("🏟️ 312 pts · 6/7 on target");
    expect(lines[2]).toBe("👟🚀💎🥅❌👟🥅");
    expect(lines[3]).toBe(`🎙️ "${reportCommentary(result)}"`);
    expect(COMMENTARY["ball-knowledge"]).toContain(reportCommentary(result));
    expect(lines[4]).toBe("https://ballknowledge.example");
    expect(text).not.toContain("Answer");
    expect(text).not.toContain("Prompt");
  });

  it("uses a miss line when nothing scored", () => {
    const blank: PlayResult = { ...result, totalScore: 0, results: [1, 2, 3, 4, 5, 6, 7].map((p) => row(p, null)) };
    const text = buildShareText(blank, "");
    expect(text.split("\n")[0]).toBe("Ball Knowledge FC 0–0 2027-01-01");
    expect(COMMENTARY.wrong).toContain(reportCommentary(blank));
    expect(text.split("\n")).toHaveLength(4);
  });

  it("stays tweet-sized for every possible commentary line", () => {
    const url = "https://ball-knowledge.example.com";
    for (const tier of ["tap-in", "worldie", "hidden-gem", "ball-knowledge"] as const) {
      for (let d = 1; d <= 28; d++) {
        const r: PlayResult = {
          ...result,
          date: `2027-01-${String(d).padStart(2, "0")}`,
          totalScore: 700,
          results: [1, 2, 3, 4, 5, 6, 7].map((p) => row(p, tier, 100)),
        };
        expect(buildShareText(r, url).length).toBeLessThanOrEqual(SHARE_MAX_LENGTH);
      }
    }
  });
});

describe("shareText", () => {
  it("prefers the native share sheet on touch devices", async () => {
    const share = vi.fn(async () => {});
    const clipboardWrite = vi.fn(async () => {});
    expect(await shareText("hi", { share, clipboardWrite, preferNative: true })).toBe("shared");
    expect(clipboardWrite).not.toHaveBeenCalled();
  });

  it("copies to clipboard on desktop, and reports cancel/failure", async () => {
    const clipboardWrite = vi.fn(async () => {});
    expect(await shareText("hi", { share: vi.fn(), clipboardWrite, preferNative: false })).toBe("copied");
    expect(clipboardWrite).toHaveBeenCalledWith("hi");

    const abort = Object.assign(new Error("cancel"), { name: "AbortError" });
    expect(
      await shareText("hi", { share: async () => Promise.reject(abort), clipboardWrite, preferNative: true }),
    ).toBe("cancelled");

    expect(await shareText("hi", { clipboardWrite: async () => Promise.reject(new Error("denied")) })).toBe(
      "failed",
    );
    expect(await shareText("hi", {})).toBe("failed");
  });
});
