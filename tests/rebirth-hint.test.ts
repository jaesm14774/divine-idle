// 輪迴 hint: the step in attack / HP a rebirth gives now, and when it is big enough to suggest
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { createState, rebirthBoost } from "../src/core/game";

describe("rebirthBoost", () => {
  it("is big on a first rebirth past ~stage 120 and small for a few stages past the record", () => {
    const s = createState(1, 0);
    s.cleared = s.maxCleared = 130;
    const a = rebirthBoost(s);
    expect(a.before).toBe(0);
    expect(a.after).toBeGreaterThan(1);
    expect(a.big).toBe(true);
    s.prestige.best = 130; s.dao = B.daoTotal(130); s.cleared = 134;
    const b = rebirthBoost(s);
    expect(b.after).toBeGreaterThan(b.before);
    expect(b.big).toBe(false);
  });
  it("is never big when a rebirth pays nothing", () => {
    const s = createState(1, 0);
    s.prestige.best = 200; s.dao = B.daoTotal(200); s.cleared = 150;
    expect(rebirthBoost(s).big).toBe(false);
  });
});
