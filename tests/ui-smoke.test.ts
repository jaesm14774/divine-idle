// @vitest-environment jsdom
// Runs the real UI (App + ArenaView) in a simulated page for several minutes of game time and fails on any
// error the page logs. jsdom has no canvas or WebGL, so drawing calls go to a do-nothing stand-in and the
// 3D layer stays off: this checks the game's logic and DOM wiring end to end, not how it looks.
import { afterAll, describe, expect, it, vi } from "vitest";

const errors: string[] = [];
function stubCanvas(): void {
  const noop = new Proxy(function () {}, {
    get: (_t, k) => (k === "canvas" ? document.createElement("canvas") : k === "measureText" ? () => ({ width: 10 }) : k === "getImageData" ? () => ({ data: new Uint8ClampedArray(4) }) : k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern" ? () => ({ addColorStop() {} }) : noop),
    apply: () => undefined, set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = function (kind: string) { return kind === "2d" ? (noop as unknown as CanvasRenderingContext2D) : null; } as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:,";
  (Element.prototype as unknown as { animate: unknown }).animate = function () { return { cancel() {}, finish() {}, addEventListener() {}, onfinish: null }; };
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  // jsdom lays nothing out: give elements a phone-sized box, so the arena draws every cast instead of skipping (it skips when it has no width)
  for (const [k, v] of [["clientWidth", 390], ["clientHeight", 640], ["offsetWidth", 390], ["offsetHeight", 640]] as const) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  HTMLElement.prototype.getBoundingClientRect = function () { return { x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 640, width: 390, height: 640, toJSON() {} } as DOMRect; };
  (globalThis as unknown as { Image: unknown }).Image = class { onload: null | (() => void) = null; onerror = null; src = ""; decode() { return Promise.resolve(); } };
}

describe("UI smoke run", () => {
  afterAll(() => vi.useRealTimers());
  it("plays several minutes of battles, catches a 天降祥瑞 and never logs an error", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date", "requestAnimationFrame", "cancelAnimationFrame"] });
    stubCanvas();
    const origErr = console.error;
    console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ").slice(0, 400)); };
    window.addEventListener("error", (e) => errors.push("uncaught " + e.message));
    document.body.innerHTML = '<div id="app"></div>';
    const { createState } = await import("../src/core/game");
    const { MemorySaveStore, serialize } = await import("../src/core/save");
    const { Session } = await import("../src/core/session");
    const { App } = await import("../src/ui/app");
    const s = createState(11, Date.now());
    s.maxCleared = 6; s.cleared = 6; s.stage = 7;
    for (const h of Object.values(s.heroes ?? {})) (h as { level: number }).level = 60;
    const store = new MemorySaveStore(); store.data = serialize(s);
    const se = new Session(store, () => Date.now(), 11);
    const app = new App(se, document.getElementById("app") as HTMLElement, () => Date.now());
    let omenSeen = 0, omenCaught = 0, kinds = new Set<string>();
    const evKinds = new Set<string>();
    const enemyMoves = new Set<string>();
    const prev = se.ev.onBattleEvents;
    se.ev.onBattleEvents = (ev, b) => { for (const e of ev) evKinds.add(e.kind); prev?.(ev, b); };
    // 6 minutes of play at 1x: sim on 100 ms ticks, a frame every ~33 ms
    for (let t = 0; t < 360_000; t += 100) {
      vi.advanceTimersByTime(33); app.render(); vi.advanceTimersByTime(33); app.render(); vi.advanceTimersByTime(34);
      app.tick(0.1); app.render();
      const orb = document.querySelector<HTMLButtonElement>(".omen:not(.caught):not(.leave)");
      if (orb) { omenSeen++; kinds.add(orb.className); orb.click(); if (orb.classList.contains("caught")) omenCaught++; }
      const eb = document.querySelector("#ebanner");
      if (eb?.classList.contains("show") && eb.textContent) enemyMoves.add(eb.querySelector("b")?.textContent ?? "");
    }
    // 一鍵最佳陣容 from the 佈陣 panel: with a full bench the team gets five gods and the page shows no error
    for (const id of ["h_athena", "h_guanyin", "h_laojun", "h_nezha", "h_zeus", "h_mazu"]) se.state.heroes[id] ??= { level: 60, rank: 1, star: 0, shards: 0 };
    (document.querySelector('[data-act="tab"][data-id="form"]') as HTMLElement | null)?.click(); app.render();
    const bt = document.querySelector<HTMLElement>('[data-act="bestteam"]');
    expect(bt).not.toBeNull();
    bt!.click(); vi.advanceTimersByTime(500); app.render();
    expect(se.state.team.filter(Boolean)).toHaveLength(5);
    console.log("best team:", se.state.team.join(","));
    // 卡關 card: after a loss on the frontier, farming the stage below keeps the wall's advice on screen
    expect(se.lastReport).not.toBeNull();
    const wallStage = se.state.maxCleared + 1;
    se.lastWall = { ...se.lastReport!, result: "lose", stage: wallStage };
    se.lastReport = { ...se.lastReport!, result: "win", stage: wallStage - 1 };
    se.state.autoPush = false;
    (document.querySelector('[data-act="tab"][data-id="battle"]') as HTMLElement | null)?.click(); app.render();
    expect(document.body.textContent).toContain(`卡在第 ${wallStage} 關`);
    expect(document.querySelector('.report [data-act="auto"]')).not.toBeNull();
    // 模擬找打法 on the wall: the card shows a simulated plan (or says today's is already the best), and 套用 fields it
    const sim = document.querySelector<HTMLButtonElement>('.report [data-act="simplan"]');
    expect(sim).not.toBeNull();
    sim!.click(); vi.advanceTimersByTime(100); app.render();
    const plan = document.querySelector(".report .plan");
    expect(plan?.textContent).toMatch(/模擬 8 場|沒有明顯更好的打法/);
    expect(document.querySelector(".report")?.hasAttribute("open")).toBe(true);
    const ap = document.querySelector<HTMLButtonElement>('.report [data-act="applyplan"]');
    console.log("plan:", plan?.textContent?.replace(/\s+/g, " ").trim());
    if (ap) {
      const before = [se.state.team.join(","), se.state.formation, se.state.tactic.focus].join("#");
      ap.click(); vi.advanceTimersByTime(100); app.render();
      expect([se.state.team.join(","), se.state.formation, se.state.tactic.focus].join("#")).not.toBe(before);
    }
    // 仙露煉魂: after stage 120 a god's detail offers dew for shards, and pressing it moves dew into that god's shards
    se.state.maxCleared = 120; se.state.dew = 50_000;
    const hid = se.state.team.find(Boolean)!;
    (document.querySelector('[data-act="tab"][data-id="roster"]') as HTMLElement | null)?.click(); app.render();
    (document.querySelector('[data-act="rostersub"][data-id="heroes"]') as HTMLElement | null)?.click(); app.render();
    (document.querySelector(`.hero-row[data-act="expand"][data-id="${hid}"]`) as HTMLElement | null)?.click(); app.render();
    const rf = document.querySelector<HTMLButtonElement>(`[data-act="refine"][data-id="${hid}"]`);
    expect(rf).not.toBeNull();
    const sh0 = se.state.heroes[hid]!.star * 1000 + se.state.heroes[hid]!.shards;
    rf!.click(); vi.advanceTimersByTime(50); app.render();
    expect(se.state.heroes[hid]!.star * 1000 + se.state.heroes[hid]!.shards).toBeGreaterThan(sh0);
    expect(se.state.dew).toBeLessThan(50_000);
    // a support's card says it casts at once and turns overheal into a 慈光 shield
    (document.querySelector('.hero-row[data-act="expand"][data-id="h_guanyin"]') as HTMLElement | null)?.click(); app.render();
    expect(document.body.textContent).toContain("搶先出手");
    expect(document.body.textContent).toContain("慈光護盾");
    // 輪迴: only progress past the rebirth record pays, and the panel says how much now and ten stages later
    se.state.prestige.best = 120; se.state.cleared = 150;
    (document.querySelector('[data-act="tab"][data-id="archive"]') as HTMLElement | null)?.click(); app.render();
    (document.querySelector('[data-act="archivesub"][data-id="prestige"]') as HTMLElement | null)?.click(); app.render();
    const pane = document.body.textContent ?? "";
    expect(pane).toContain("超過輪迴紀錄（第 120 關）");
    expect(pane).toContain("再推 10 關（第 160 關）");
    expect(pane).toMatch(/輪迴後全隊攻擊、生命、靈石 \+\d+% → \+\d+%/);
    const pb = document.querySelector<HTMLButtonElement>('[data-act="prestige"]')!;
    expect(pb.disabled).toBe(false);
    se.state.cleared = 110; (document.querySelector('[data-act="archivesub"][data-id="prestige"]') as HTMLElement | null)?.click(); app.render();
    expect(document.body.textContent).toContain("通關第 121 關起輪迴才有道果");
    expect(document.querySelector<HTMLButtonElement>('[data-act="prestige"]')!.disabled).toBe(true);
    // 香火: hidden before the story ends; after it, the button spends 靈石 for a level
    expect(document.querySelector('[data-act="incenseall"]')).toBeNull();
    const mc = se.state.maxCleared, g0 = se.state.gold;
    se.state.maxCleared = 240; se.state.gold = 1e10;
    (document.querySelector('[data-act="archivesub"][data-id="prestige"]') as HTMLElement | null)?.click(); app.render();
    expect(document.body.textContent).toContain("香火（Lv0）");
    document.querySelector<HTMLButtonElement>('[data-act="incenseall"]')!.click(); vi.advanceTimersByTime(50); app.render();
    expect(se.state.prestige.incense).toBeGreaterThan(5);
    se.state.maxCleared = mc; se.state.gold = g0; se.state.prestige.incense = 0;
    // stuck at this life's wall with a big rebirth step: the stuck card suggests it, with a way to the panel
    se.state.prestige.best = 0; se.state.dao = 0; se.state.prestige.daoSpent = 0; se.state.cleared = 150; se.state.autoPush = false;
    // (with no growth tap worth 5% left: a big one comes before the rebirth line)
    const gold0 = se.state.gold, dew0 = se.state.dew; se.state.gold = 0; se.state.dew = 0;
    se.state.recordAt = 0; se.state.playMs = Math.max(se.state.playMs ?? 0, 3600_000); // (and the wall has held long enough for even a big step)
    se.lastReport = null; se.lastWall = { stage: 151, result: "lose", time: 30, wave: 1, waves: 3, heroes: [], notes: [] } as never;
    (document.querySelector('[data-act="tab"][data-id="battle"]') as HTMLElement | null)?.click(); app.render();
    expect(document.body.textContent).toContain("可以考慮輪迴");
    expect(document.querySelector('[data-act="tab"][data-id="prestige"]')).not.toBeNull();
    // with nothing to grow, the rebirth line comes first in the stuck card
    expect(document.querySelector(".stuck .plan")?.textContent).toContain("可以考慮輪迴");
    // 自動找打法 can be switched off from the stuck card, and back on
    expect(document.body.textContent).toContain("自動找打法：開");
    document.querySelector<HTMLButtonElement>('[data-act="autoplan"]')!.click(); app.render();
    expect(se.state.autoPlanOff).toBe(true);
    expect(document.body.textContent).toContain("自動找打法：關");
    document.querySelector<HTMLButtonElement>('[data-act="autoplan"]')!.click(); app.render();
    expect(se.state.autoPlanOff).toBeUndefined();
    se.state.gold = gold0; se.state.dew = dew0;
    // 靈石坊: after the daily 天命符 are bought, the row offers a 加購 at a higher price, and pressing it buys one more
    se.state.gold = 1e12;
    // sub-pages open with progress: on stage 2 with no 法器 there is no 法器 or 靈石坊 page yet, and both come back later
    {
      const mc = se.state.maxCleared, gear = se.state.gear;
      se.state.maxCleared = 2; se.state.gear = [];
      (document.querySelector('[data-act="tab"][data-id="roster"]') as HTMLElement | null)?.click(); app.render();
      expect(document.querySelector('[data-act="rostersub"][data-id="heroes"]')).not.toBeNull();
      expect(document.querySelector('[data-act="rostersub"][data-id="gear"]')).toBeNull();
      (document.querySelector('[data-act="tab"][data-id="summon"]') as HTMLElement | null)?.click(); app.render();
      expect(document.querySelector('[data-act="summonsub"][data-id="shop"]')).toBeNull();
      se.state.maxCleared = mc; se.state.gear = gear; app.render();
      (document.querySelector('[data-act="tab"][data-id="roster"]') as HTMLElement | null)?.click(); app.render();
      expect(document.querySelector('[data-act="rostersub"][data-id="gear"]')).not.toBeNull();
    }
    (document.querySelector('[data-act="tab"][data-id="summon"]') as HTMLElement | null)?.click(); app.render();
    (document.querySelector('[data-act="summonsub"][data-id="shop"]') as HTMLElement | null)?.click(); app.render();
    (document.querySelector('[data-act="shopall"]') as HTMLElement | null)?.click(); vi.advanceTimersByTime(50); app.render();
    (document.querySelector('[data-act="summonsub"][data-id="shop"]') as HTMLElement | null)?.click(); app.render();
    const extra = document.querySelector<HTMLButtonElement>('[data-act="shopbuy"][data-id="s_ticket"]')!;
    expect(extra.textContent).toContain("加購");
    expect(extra.disabled).toBe(false);
    const tk = se.state.ticket; extra.click(); vi.advanceTimersByTime(50);
    expect(se.state.ticket).toBe(tk + 1);
    console.error = origErr;
    console.log("events seen:", [...evKinds].join(","), "| omens seen/caught:", omenSeen, omenCaught, "| stage now", se.state.stage, "cleared", se.state.cleared);
    expect(errors).toEqual([]);
    expect(evKinds.has("death")).toBe(true);
    expect(omenCaught).toBeGreaterThan(0);
    console.log("enemy moves shown:", [...enemyMoves].join(" / "));
    expect(enemyMoves.size).toBeGreaterThan(2); // monsters cast their own moves, and the player sees them named
  }, 120_000);
});
