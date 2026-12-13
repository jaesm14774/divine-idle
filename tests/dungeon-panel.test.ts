// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { renderChallenge } from "../src/ui/challenge-panel";

const DAY = 86_400_000;
const html = (se: Session, dgSel: Record<string, number> = {}, sub: "dungeon" | "tower" = "dungeon") => {
  const el = document.createElement("div");
  el.innerHTML = renderChallenge(se, 5 * DAY, { sub, dgSel, towerSel: 1 });
  return el;
};

describe("副本 panel", () => {
  it("a new floor can be pushed with no tries left, and says it is free and what the first clear pays", () => {
    const se = new Session(new MemorySaveStore(), () => 5 * DAY, 1);
    for (const d of B.dungeons) { se.state.dungeon.cleared[d.id] = 4; se.state.dungeon.used[d.id] = B.dungeonEntriesPerDay; }
    const el = html(se);
    const go = el.querySelector<HTMLButtonElement>('[data-act="dggo"][data-id="d_gold:5"]')!;
    expect(go.disabled).toBe(false);
    expect(go.textContent).toContain("不扣次數");
    expect(el.textContent).toContain("首通獎勵");
    // stepping back to a cleared floor: that costs a try, and none are left
    const back = html(se, { d_gold: 4 }).querySelector<HTMLButtonElement>('[data-act="dggo"][data-id="d_gold:4"]')!;
    expect(back.disabled).toBe(true);
    expect(back.textContent).toContain("扣 1 次");
  });

  it("連闖 buttons appear once the first floor is cleared by hand", () => {
    const se = new Session(new MemorySaveStore(), () => 5 * DAY, 1);
    expect(html(se, {}, "tower").querySelector('[data-act="towerpush"]')).toBeNull();
    expect(html(se).querySelector<HTMLButtonElement>('[data-act="dgpush"]')!.disabled).toBe(true);
    se.state.tower.best = 1;
    for (const d of B.dungeons) se.state.dungeon.cleared[d.id] = 1;
    expect(html(se, {}, "tower").querySelector('[data-act="towerpush"]')).not.toBeNull();
    expect(html(se).querySelector<HTMLButtonElement>('[data-act="dgpush"]')!.disabled).toBe(false);
  });
});

describe("世界王 panel", () => {
  it("names today's boss faction, the faction that counters it and how many fielded gods do", async () => {
    const { wbBossId } = await import("../src/core/modes/worldboss");
    const { enemyById, heroById, HEROES } = await import("../src/core/data");
    const { BEATS } = await import("../src/core/balance");
    const se = new Session(new MemorySaveStore(), () => 5 * DAY, 1);
    se.state.maxCleared = se.state.cleared = 40;
    const f = enemyById.get(wbBossId(5 * DAY))!.faction;
    const counter = Object.keys(BEATS).find((k) => BEATS[k] === f);
    const el = document.createElement("div");
    el.innerHTML = renderChallenge(se, 5 * DAY, { sub: "boss", dgSel: {}, towerSel: 1 });
    expect(el.textContent).toContain("今天的 Boss 屬");
    if (counter) {
      const two = HEROES.filter((h) => h.faction === counter).slice(0, 2).map((h) => h.id);
      for (const id of two) se.state.heroes[id] = { level: 10, rank: 0, star: 0, shards: 0 };
      se.state.team = [two[0]!, two[1]!, null, null, null];
      el.innerHTML = renderChallenge(se, 5 * DAY, { sub: "boss", dgSel: {}, towerSel: 1 });
      expect(el.textContent).toMatch(/傷害 \+20%（上場 2 位）/);
      expect(heroById.get(two[0]!)!.faction).toBe(counter);
    }
  });
});
