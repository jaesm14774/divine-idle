// Bugs from the third playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { catchUpHero, oneClickDaily } from "../src/core/bulk";
import { createState } from "../src/core/game";
import { advById, choiceBlocked, resolveAdventure } from "../src/core/modes/adventure";
import { Rng } from "../src/core/rng";

describe("playtest fixes, round 3", () => {
  it("奇遇: buying the crate without enough 靈石 is refused, never swapped for a worse reward", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 30;
    s.adventure.pending = "merchant_crate"; s.gold = 0;
    const buy = advById.get("merchant_crate")!.choices.find((c) => c.id === "buy")!;
    expect(choiceBlocked(s, buy)).toMatch(/靈石不夠/);
    const r = resolveAdventure(s, "buy", 0, new Rng(1));
    expect(r.ok).toBe(false);
    expect(s.adventure.pending).toBe("merchant_crate");
    expect(s.gold).toBe(0);
    s.gold = buy.price!(s).gold;
    expect(choiceBlocked(s, buy)).toBeNull();
    const ok = resolveAdventure(s, "buy", 0, new Rng(1));
    expect(ok.ok).toBe(true);
    expect(s.gold).toBe(0);
  });

  it("一鍵日常 with nothing to claim names the tasks still to play, not 'all done'", () => {
    const s = createState(4, 0); s.maxCleared = s.cleared = 2;
    const now = 0;
    oneClickDaily(s, now, new Rng(1));
    const again = oneClickDaily(s, now, new Rng(1));
    expect(again.ok).toBe(false);
    expect(again.lines[0]).not.toContain("都做完了");
    expect(again.lines[0]).toMatch(/還要自己打/);
  });

  it("傳功 names the god once (no 傳功傳功)", () => {
    const s = createState(5, 0); s.maxCleared = s.cleared = 40;
    for (const id of ["h_athena", "h_guanyin", "h_laojun", "h_nezha", "h_zeus"]) s.heroes[id] = { level: 40, rank: 1, star: 0, shards: 0 };
    s.heroes.h_wukong = { level: 1, rank: 0, star: 0, shards: 0 };
    s.gold = 1e9; s.dew = 1e9;
    const r = catchUpHero(s, "h_wukong");
    expect(r.ok).toBe(true);
    expect(r.lines[0]).not.toMatch(/^傳功/);
    expect(r.lines[0]).toMatch(/等級 1 →/);
  });
});
