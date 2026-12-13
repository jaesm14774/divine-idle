import { describe, expect, it } from "vitest";
import { dailyAgenda } from "../src/core/agenda";
import { createState } from "../src/core/game";
import { TAB_UNLOCK, UNLOCK_ORDER, lockReason, nextUnlock, tabUnlocked } from "../src/core/unlocks";

const DAY = 86_400_000;

describe("新手分頁漸進解鎖", () => {
  it("a new player sees only 征戰 and 仙班", () => {
    const s = createState(1, 10 * DAY);
    const open = UNLOCK_ORDER.filter((t) => tabUnlocked(s, t));
    expect(open.sort()).toEqual(["battle", "roster"]);
    expect(nextUnlock(s)?.tab).toBe("summon");
  });

  it("the tabs open one by one as stages are cleared, then nothing is left to open", () => {
    const s = createState(1, 10 * DAY);
    const seen: string[] = [];
    for (let st = 0; st <= 12; st++) {
      s.maxCleared = st;
      const n = nextUnlock(s);
      if (n && !seen.includes(n.tab)) seen.push(n.tab);
    }
    expect(seen).toEqual(["summon", "trial", "archive"]);
    s.maxCleared = 10;
    expect(nextUnlock(s)).toBeNull();
    expect(UNLOCK_ORDER.every((t) => tabUnlocked(s, t))).toBe(true);
  });

  it("uses the highest stage ever cleared, so 輪迴 never locks a tab again", () => {
    const s = createState(1, 10 * DAY);
    s.maxCleared = 40; s.cleared = 0; s.stage = 1;
    expect(UNLOCK_ORDER.every((t) => tabUnlocked(s, t))).toBe(true);
  });

  it("every closed tab explains when it opens and what it holds", () => {
    for (const t of UNLOCK_ORDER) {
      if (TAB_UNLOCK[t].stage === 0) continue;
      expect(lockReason(t)).toContain(`第 ${TAB_UNLOCK[t].stage} 關`);
      expect(lockReason(t)).toContain(TAB_UNLOCK[t].name);
      expect(TAB_UNLOCK[t].why.length).toBeGreaterThan(4);
    }
  });

  it("今日行程 lists no 歷練 or 祈願 shortcut while that tab is closed", () => {
    const s = createState(1, 10 * DAY);
    expect(dailyAgenda(s, 10 * DAY).items).toEqual([]);
    s.maxCleared = 1;
    expect(dailyAgenda(s, 10 * DAY).items.map((i) => i.key)).toEqual(["summon"]);
    s.maxCleared = 5;
    const keys = dailyAgenda(s, 10 * DAY).items.map((i) => i.key);
    expect(keys).toContain("tower");
    expect(keys).toContain("summon");
  });
});
