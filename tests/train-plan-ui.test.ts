// @vitest-environment jsdom
// A save from the eighth playtest stuck at stage 236 for days with Lv1 SSRs on the bench (tests/fixtures/wall236.json).
import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
describe("培養後備 in the stuck card (eighth playtest)", () => {
  it("shows 先培養後備 on a wall the bench breaks, and the button raises and fields that god", async () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
    document.body.innerHTML = '<div id="app"></div>';
    const { normalize, MemorySaveStore, serialize } = await import("../src/core/save");
    const { Session } = await import("../src/core/session");
    const { App } = await import("../src/ui/app");
    const s = normalize(JSON.parse(fs.readFileSync("tests/fixtures/wall236.json", "utf8")), Date.now());
    // round 14 made 瑤羽鳳儀仙 stronger and the Lv200 team now breaks 236 by itself: Lv180 keeps it a wall only the bench breaks
    for (const id of s.team) if (id) s.heroes[id]!.level = Math.floor(s.heroes[id]!.level * 0.9);
    const store = new MemorySaveStore(); store.data = serialize(s);
    const se = new Session(store, () => Date.now(), 11);
    const app = new App(se, document.getElementById("app") as HTMLElement, () => Date.now()) as any;
    const stage = se.state.cleared + 1;
    const { bestPlan, benchPlan } = await import("../src/core/autoteam");
    const p = bestPlan(se.state); app.plan = { ...p, train: benchPlan(se.state, p), key: app.planKey(stage) };
    const html = app.planHtml(stage);
    const host = document.createElement("div"); host.innerHTML = html; document.getElementById("app")!.appendChild(host);
    const btn = host.querySelector<HTMLElement>('[data-act="trainplan"]')!;
    expect(btn).toBeTruthy();
    const id = p && app.plan.train.id;
    btn.click();
    expect(se.state.team.includes(id)).toBe(true);
  }, 60000);
});
