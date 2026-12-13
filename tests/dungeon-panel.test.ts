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
