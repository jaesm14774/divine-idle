// Fixes from the ninth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, rebirthBoost, rebirthWorth } from "../src/core/game";
import { B } from "../src/core/balance";

describe("playtest fixes, round 9", () => {
  it("a big 輪迴 step still waits until the wall has held for a while", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 68;
    expect(rebirthBoost(s).big).toBe(true);
    s.recordAt = 1_000_000;
    expect(rebirthWorth(s, 1_000_000 + 60_000)).toBe(false);
    expect(rebirthWorth(s, 1_000_000 + B.rebirthBigStallMs)).toBe(true);
  });
});
