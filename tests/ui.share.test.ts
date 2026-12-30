import { describe, expect, it, vi } from "vitest";
import type { PlayResult, PromptResult, Tier } from "@/lib/types";
import { buildShareText, emojiGrid, shareText } from "@/lib/client/share";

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
  totalScore: 412,
  final: false,
  results: [
    row(3, "hidden-gem", 92),
    row(1, "tap-in", 34),
    row(2, "worldie", 81),
    row(4, "ball-knowledge", 99),
    row(5, null),
    row(6, "tap-in", 40),
    row(7, "worldie", 66),
  ],
};

describe("share text", () => {
  it("builds the emoji grid in position order", () => {
    expect(emojiGrid(result.results)).toBe("🟩🟦🟪🟨⬛🟩🟦");
  });

  it("includes date, score, correct count, grid and URL with no spoilers", () => {
    const text = buildShareText(result, "https://ballknowledge.example");
    expect(text).toBe(
      ["Ball Knowledge ⚽ 2027-01-01", "412 pts · 6/7", "🟩🟦🟪🟨⬛🟩🟦", "https://ballknowledge.example"].join("\n"),
    );
    expect(text).not.toContain("Answer");
    expect(text).not.toContain("Prompt");
  });

  it("omits the URL line when none is given", () => {
    expect(buildShareText(result, "").split("\n")).toHaveLength(3);
  });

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
