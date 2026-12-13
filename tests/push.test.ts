// 連闖: tower / new dungeon floors fought instantly until the first loss; formation unlocks are announced.
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { HEROES } from "../src/core/data";
import { createState, onStageWin } from "../src/core/game";
import { pushDungeons, pushTower, towerPushOpen } from "../src/core/modes/push";
import { Rng } from "../src/core/rng";

function strong(lv: number) {
  const s = createState(7, 0); s.maxCleared = s.cleared = 120;
  for (const h of HEROES.slice(0, 8)) s.heroes[h.id] = { level: lv, rank: 4, star: 1, shards: 0 };
  s.team = HEROES.slice(0, 5).map((h) => h.id);
  return s;
}

describe("連闖", () => {
  it("tower: closed until floor 1 is cleared by hand, then climbs until the first loss and pays first clears", () => {
    const s = strong(60);
    expect(towerPushOpen(s)).toBe(false);
    expect(pushTower(s, new Rng(1)).ok).toBe(false);
    s.tower.best = 1;
    const dew = s.dew;
    const r = pushTower(s, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.tower.best).toBeGreaterThan(1);
    expect(s.tower.best).toBeLessThanOrEqual(31);
    expect(s.dew).toBeGreaterThan(dew);
    expect(r.lines[0]).toMatch(/連闖 \d+ 層/);
    // a weak team stops at once and says so, changing nothing
    const w = strong(1); w.tower.best = 40;
    const r2 = pushTower(w, new Rng(1));
    expect(r2.ok).toBe(false);
    expect(w.tower.best).toBe(40);
    expect(r2.lines[0]).toMatch(/第 41 層打不過/);
  });

  it("dungeons: pushes new floors of dungeons cleared once, spending no tries", () => {
    const s = strong(60);
    for (const d of B.dungeons) s.dungeon.cleared[d.id] = 1;
    const r = pushDungeons(s, new Rng(2));
    expect(r.ok).toBe(true);
    for (const d of B.dungeons) expect(s.dungeon.used[d.id] ?? 0).toBe(0);
    expect(B.dungeons.some((d) => (s.dungeon.cleared[d.id] ?? 0) > 1)).toBe(true);
  });

  it("clearing a formation's stage for the first time announces it", () => {
    const s = createState(8, 0); s.maxCleared = s.cleared = 9;
    const r = onStageWin(s, 10, new Rng(1));
    expect(r.unlocked.some((u) => u.startsWith("陣法・"))).toBe(true);
    const again = onStageWin(s, 10, new Rng(1));
    expect(again.unlocked.some((u) => u.startsWith("陣法・"))).toBe(false);
  });
});
