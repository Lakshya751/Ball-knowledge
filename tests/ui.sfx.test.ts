import { describe, expect, it } from "vitest";
import * as sfx from "@/lib/client/sfx";

describe("sfx", () => {
  it("is off by default and every effect is a safe no-op without Web Audio", () => {
    expect(sfx.soundEnabled()).toBe(false);
    expect(() => {
      sfx.whistle(3, true);
      sfx.kick();
      sfx.crowd("ball-knowledge");
      sfx.groan();
      sfx.tick(true);
      sfx.pop();
    }).not.toThrow();
  });

  it("can be switched on even where audio and storage are unavailable", () => {
    expect(() => sfx.setSoundEnabled(true)).not.toThrow();
    expect(sfx.soundEnabled()).toBe(true);
    expect(() => sfx.crowd("tap-in")).not.toThrow();
    sfx.setSoundEnabled(false);
    expect(sfx.soundEnabled()).toBe(false);
  });
});
