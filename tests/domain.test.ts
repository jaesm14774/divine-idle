// 洞天福地: stationing, crowding, payouts, telegraphed incursions (hold / lose / ward / gift / evacuate / retake),
// raids on the simulated neighbours, moods and alliances, the 8-hour catch-up, save hygiene.
import { describe, expect, it } from "vitest";
import { createState } from "../src/core/game";
import {
  DOMAIN, NEIGHBORS, advance, autoStation, domainUnlocked, evacuate, gift, giftCost, groupSpeed, kidCount, powerOf, progressOf, raid,
  raidsPerDay, recall, station, sumPower, totalPower, unitsOf, veinValue, ward, wardsPerDay, whereIs,
} from "../src/core/modes/domain";
import { purchase } from "../src/core/premium";
import { deserialize, serialize } from "../src/core/save";
import { Session } from "../src/core/session";
import { MemorySaveStore } from "../src/core/save";
import type { GameState, NbrVein, Plot } from "../src/core/types";

const DAY = 86_400_000;
const NOW = 20 * DAY + 3_600_000;
const TEAM = ["h_lingui", "h_yujian", "h_fenyu", "h_fulu", "h_yunjie"];
/** stage 40, five on the team, six on the bench (2 SSR, 2 SR, 2 R) */
function home(): GameState {
  const s = createState(7, NOW);
  for (const id of [...TEAM, "h_chiyan", "h_yaochi", "h_leiding", "h_fumo", "h_puti", "h_yecha"]) s.heroes[id] = { level: 40, star: 0, rank: 2, shards: 0 };
  s.team = [...TEAM];
  s.maxCleared = 40; s.cleared = 40; s.gold = 1e9;
  advance(s, NOW); // first tick: the six veins and the neighbours' veins appear
  return s;
}
const plot = (s: GameState, i: number) => s.domain.plots[i] as Plot;
/** put a known vein on a plot */
function vein(s: GameState, i: number, grade = 3, kind: "ore" | "herb" | "talisman" | "crystal" = "ore") {
  const total = DOMAIN.work[grade - 1] as number;
  plot(s, i).vein = { kind, grade, total, left: total };
  return plot(s, i).vein!;
}
/** silence the neighbours so a test only sees what it sets up */
const quiet = (s: GameState) => { for (const n of s.domain.nbrs) n.nextAct = Number.MAX_SAFE_INTEGER; s.domain.inc = []; };

describe("洞天 access and units", () => {
  it("is closed before stage 12 and opens with six veins and five neighbours", () => {
    const s = createState(1, NOW);
    expect(domainUnlocked(s)).toBe(false);
    expect(station(s, NOW, 0, ["kid1"]).ok).toBe(false);
    advance(s, NOW + 60_000);
    expect(s.domain.plots.every((p) => !p.vein)).toBe(true);
    const h = home();
    expect(h.domain.plots).toHaveLength(6);
    expect(h.domain.plots.every((p) => p.vein && p.vein.left === p.vein.total)).toBe(true);
    expect(h.domain.nbrs).toHaveLength(NEIGHBORS.length);
    expect(h.domain.nbrs.every((n) => n.veins.length === 3 && n.veins.every((v) => v.left > 0))).toBe(true);
  });

  it("only the 靈童 and benched heroes can be stationed; 威懾 follows rarity and stars", () => {
    const s = home();
    const ids = unitsOf(s, NOW).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["kid1", "kid2", "h_chiyan", "h_puti"]));
    expect(ids.some((id) => TEAM.includes(id))).toBe(false);
    expect(kidCount(s, NOW)).toBe(2);
    expect([powerOf(s, "kid1"), powerOf(s, "h_puti"), powerOf(s, "h_leiding"), powerOf(s, "h_chiyan")]).toEqual([1, 2, 3, 4]);
    s.heroes.h_chiyan!.star = 3;
    expect(powerOf(s, "h_chiyan")).toBe(5);
    expect(station(s, NOW, 0, ["h_lingui"]).ok).toBe(false); // on the battle team
    expect(totalPower(s, NOW)).toBe(1 + 1 + 5 + 4 + 3 + 3 + 2 + 2);
  });

  it("a hero that joins the battle team is pulled off its vein", () => {
    const s = home(); quiet(s);
    expect(station(s, NOW, 0, ["h_chiyan"]).ok).toBe(true);
    s.team[0] = "h_chiyan";
    advance(s, NOW + 10_000);
    expect(plot(s, 0).units).toEqual([]);
  });
});

describe("洞天 working a vein", () => {
  it("crowding: two on one vein work 85% each, and the matching role works 1.5x", () => {
    const s = home();
    expect(groupSpeed(s, ["kid1"], "ore")).toBeCloseTo(1);
    expect(groupSpeed(s, ["kid1", "kid2"], "ore")).toBeCloseTo(1.7);
    expect(groupSpeed(s, ["h_fumo"], "ore")).toBeCloseTo(DOMAIN.affinity); // 守護 → 靈礦
    expect(groupSpeed(s, ["h_fumo"], "herb")).toBeCloseTo(1);
    // so spreading the same people over more veins digs more in total
    expect(groupSpeed(s, ["kid1"], "ore") * 2).toBeGreaterThan(groupSpeed(s, ["kid1", "kid2"], "ore"));
  });

  it("a finished vein pays, gives experience, and the same people start on the next vein by themselves", () => {
    const s = home(); quiet(s);
    vein(s, 0, 1, "ore");
    station(s, NOW, 0, ["kid1"]);
    const gold = s.gold;
    advance(s, NOW + 301_000); // grade 1 = 300 unit-seconds
    expect(s.gold).toBeGreaterThan(gold);
    expect(s.domain.exp).toBe(10);
    expect(plot(s, 0).vein).toBeNull();
    expect(plot(s, 0).units).toEqual(["kid1"]);
    advance(s, NOW + 301_000 + DOMAIN.respawnMs + 10_000);
    expect(plot(s, 0).vein).not.toBeNull();
    expect(progressOf(plot(s, 0).vein!)).toBeGreaterThan(0); // already being worked
    expect(s.domain.report.gold).toBe(s.gold - gold);
  });

  it("higher grades pay more per unit of work (the reward for staying exposed longer)", () => {
    const per = [1, 2, 3, 4, 5].map((g) => veinValue({ grade: g, total: DOMAIN.work[g - 1] as number }) / (DOMAIN.work[g - 1] as number));
    for (let i = 1; i < per.length; i++) expect(per[i]!).toBeGreaterThan(per[i - 1]!);
  });

  it("一鍵派駐 only fills my own veins and never raids", () => {
    const s = home(); quiet(s);
    const r = autoStation(s, NOW);
    expect(r.ok && r.value).toBe(8);
    expect(s.domain.raids).toBe(0);
    expect(s.domain.nbrs.every((n) => n.veins.every((v) => v.units.length === 0))).toBe(true);
    expect(s.domain.plots.every((p) => p.units.length >= 1)).toBe(true);
  });
});

describe("洞天 incursions", () => {
  const incoming = (s: GameState, p: number, power: number, at: number) => { s.domain.inc.push({ id: s.domain.nextInc++, by: 0, plot: p, power, est: [power - 1, power + 1], at }); };

  it("holds when my 威懾 is at least theirs", () => {
    const s = home(); quiet(s); vein(s, 0);
    station(s, NOW, 0, ["h_chiyan"]); // 4
    incoming(s, 0, 4, NOW + 30_000);
    advance(s, NOW + 40_000);
    expect(plot(s, 0).foe).toBeNull();
    expect(plot(s, 0).units).toEqual(["h_chiyan"]);
    expect(s.domain.report.held).toBe(1);
  });

  it("loses the vein when outmatched: half of what was dug is kept, the people come home unharmed, the plot is safe for 2 hours", () => {
    const s = home(); quiet(s); const v = vein(s, 0, 3, "ore");
    station(s, NOW, 0, ["h_puti"]); // 2
    v.left = v.total / 2;
    const gold = s.gold;
    incoming(s, 0, 3, NOW + 10_000);
    advance(s, NOW + 15_000);
    expect(plot(s, 0).foe).toEqual({ by: 0, power: 3 });
    expect(plot(s, 0).units).toEqual([]);
    expect(s.domain.shock.h_puti).toBeUndefined();
    expect(s.gold).toBeGreaterThan(gold);
    expect(plot(s, 0).safeUntil).toBeGreaterThan(NOW + DOMAIN.safeMs - 60_000);
    expect(s.domain.report.lost).toBe(1);
  });

  it("護山陣 stops it; 送禮 turns the neighbour back; 撤走 keeps everything dug so far", () => {
    const a = home(); quiet(a); vein(a, 0); station(a, NOW, 0, ["kid1"]);
    expect(ward(a, NOW).ok).toBe(true);
    incoming(a, 0, 9, NOW + 10_000);
    advance(a, NOW + 15_000);
    expect(plot(a, 0).foe).toBeNull();
    expect(wardsPerDay(a, NOW)).toBe(2);
    ward(a, NOW); expect(ward(a, NOW).ok).toBe(false);

    const b = home(); quiet(b); vein(b, 0); station(b, NOW, 0, ["kid1"]);
    incoming(b, 0, 9, NOW + 60_000);
    const cost = giftCost(b), gold = b.gold;
    expect(gift(b, NOW, 0).ok).toBe(true);
    expect(b.gold).toBe(gold - cost);
    expect(b.domain.inc).toEqual([]);
    expect(b.domain.nbrs[0]!.mood).toBe(DOMAIN.giftMood);

    const c = home(); quiet(c); const v = vein(c, 0, 3, "herb"); station(c, NOW, 0, ["kid1"]);
    v.left = v.total * 0.25;
    incoming(c, 0, 9, NOW + 60_000);
    const dew = c.dew;
    expect(evacuate(c, NOW, 0).ok).toBe(true);
    expect(c.dew).toBeGreaterThan(dew);
    expect(plot(c, 0).vein).toBeNull();
    expect(c.domain.inc).toEqual([]);
  });

  it("a taken vein can be won back with more 威懾; too little sends the party home to rest", () => {
    const s = home(); quiet(s); vein(s, 0);
    plot(s, 0).foe = { by: 2, power: 4 };
    const weak = station(s, NOW, 0, ["h_leiding"]); // 3
    expect(weak.ok).toBe(false);
    expect(s.domain.shock.h_leiding).toBe(NOW + DOMAIN.shockMs);
    expect(station(s, NOW, 0, ["h_leiding"]).ok).toBe(false); // resting
    const strong = station(s, NOW, 0, ["h_chiyan", "kid1"]); // 5
    expect(strong.ok).toBe(true);
    expect(plot(s, 0).foe).toBeNull();
    expect(plot(s, 0).units).toEqual(["h_chiyan", "kid1"]);
  });

  it("neighbours only come where they expect to win, and never while allied", () => {
    const s = home();
    // everyone stacked on one plot: nobody can beat it, so 8 hours pass without a loss
    const all = unitsOf(s, NOW).map((u) => u.id).slice(0, DOMAIN.maxPerPlot);
    station(s, NOW, 0, all);
    advance(s, NOW + 8 * 3_600_000);
    expect(s.domain.report.lost).toBe(0);
    // spread thin and friendless: over 8 hours somebody takes something
    const t = home();
    autoStation(t, NOW);
    advance(t, NOW + 8 * 3_600_000);
    expect(t.domain.report.lost).toBeGreaterThan(0);
    // spread thin but allied with everyone: nobody comes
    const u = home();
    for (const n of u.domain.nbrs) n.mood = 100;
    autoStation(u, NOW);
    advance(u, NOW + 4 * 3_600_000);
    expect(u.domain.report.lost).toBe(0);
  });
});

describe("洞天 raids and feelings", () => {
  const target = (s: GameState, ni: number, guard: number): NbrVein => { const v = s.domain.nbrs[ni]!.veins[0]!; v.guard = guard; v.est = [Math.max(0, guard - 1), guard + 1]; v.left = v.total; v.units = []; return v; };

  it("a raid needs MORE 威懾 than the guard; it costs a raid and 25 好感", () => {
    const s = home(); quiet(s); const v = target(s, 0, 3);
    const tie = raid(s, NOW, 0, 0, ["h_leiding"]); // 3 vs 3
    expect(tie.ok).toBe(false);
    expect(s.domain.shock.h_leiding).toBe(NOW + DOMAIN.shockMs);
    expect(s.domain.nbrs[0]!.mood).toBe(DOMAIN.failMood);
    expect(v.est).toEqual([3, 3]); // a failed raid at least tells the truth
    const win = raid(s, NOW, 0, 0, ["h_chiyan"]); // 4 vs 3
    expect(win.ok).toBe(true);
    expect(v.units).toEqual(["h_chiyan"]);
    expect(s.domain.nbrs[0]!.mood).toBe(DOMAIN.failMood + DOMAIN.raidMood);
    expect(s.domain.raids).toBe(2);
    expect(whereIs(s.domain, "h_chiyan")).toEqual({ nbr: 0, vein: 0 });
  });

  it("the raided vein pays in full when my people finish it", () => {
    const s = home(); quiet(s); const v = target(s, 3, 0);
    v.kind = "herb"; v.left = 20;
    expect(raid(s, NOW, 3, 0, ["kid1"]).ok).toBe(true);
    s.domain.inc = [];
    const dew = s.dew;
    advance(s, NOW + 30_000);
    expect(s.dew).toBeGreaterThan(dew);
    expect(v.units).toEqual([]);
  });

  it("a counter-raid drives off a party that is too small (it keeps half and must rest)", () => {
    const s = home(); quiet(s); const v = target(s, 2, 0);
    raid(s, NOW, 2, 0, ["kid1"]);
    s.domain.inc = [{ id: 99, by: 2, nv: 0, power: 5, est: [4, 6], at: NOW + 10_000 }];
    v.left = v.total / 2;
    advance(s, NOW + 15_000);
    expect(v.units).toEqual([]);
    expect(v.guard).toBe(5);
    expect(s.domain.shock.kid1).toBeGreaterThan(NOW);
  });

  it("the daily raid limit holds, and an ally can only be raided by breaking the alliance", () => {
    const s = home(); quiet(s);
    s.domain.nbrs[4]!.mood = 60;
    target(s, 4, 0);
    expect(raid(s, NOW, 4, 0, ["kid1"]).ok).toBe(false);
    expect(raid(s, NOW, 4, 0, ["kid1"], true).ok).toBe(true);
    expect(s.domain.nbrs[4]!.mood).toBe(DOMAIN.betrayMood);
    s.domain.raids = raidsPerDay(s, NOW);
    target(s, 3, 0);
    expect(raid(s, NOW, 3, 0, ["kid2"]).ok).toBe(false);
    advance(s, NOW + DAY);
    expect(s.domain.raids).toBe(0);
  });

  it("three gifts a day; 50 好感 makes an ally who sends something back the next day", () => {
    const s = home(); quiet(s);
    expect(gift(s, NOW, 4).ok).toBe(true); // 善緣居士 starts at +30
    expect(s.domain.nbrs[4]!.mood).toBe(50);
    gift(s, NOW, 0); gift(s, NOW, 0);
    expect(gift(s, NOW, 0).ok).toBe(false);
    s.domain.nbrs[4]!.mood = 100;
    advance(s, NOW + DAY);
    expect(s.domain.log.some((l) => l.kind === "gift" && l.text.includes("回禮"))).toBe(true);
    expect(s.domain.gifts).toBe(0);
  });

  it("洞天令 (simulated purchase) adds a 靈童, a 護山陣 and two raids a day", () => {
    const s = home();
    const before = [kidCount(s, NOW), wardsPerDay(s, NOW), raidsPerDay(s, NOW)];
    expect(purchase(s, "dpass", NOW).ok).toBe(true);
    expect([kidCount(s, NOW), wardsPerDay(s, NOW), raidsPerDay(s, NOW)]).toEqual([before[0]! + 1, before[1]! + 1, before[2]! + 2]);
    expect(kidCount(s, NOW + 31 * DAY)).toBe(before[0]);
  });
});

describe("洞天 clock and saves", () => {
  it("replays at most 8 hours, and the same save always replays the same way", () => {
    const a = home(), b = home();
    autoStation(a, NOW); autoStation(b, NOW);
    advance(a, NOW + 3 * DAY); advance(b, NOW + 3 * DAY);
    expect(serialize(a)).toBe(serialize(b));
    expect(a.domain.at).toBeGreaterThan(NOW + 3 * DAY - DOMAIN.tickMs);
    const c = home(); autoStation(c, NOW); advance(c, NOW + 8 * 3_600_000);
    // 3 days away earns what 8 hours earn (same order of magnitude: both replay 8 hours of ticks). The two windows start from
    // different states (after 3 days every neighbour's first action is overdue and fires on the first tick), so the exact event
    // count differs (measured: the 3-day replay earns ~0.4x of a fresh 8 hours, because the overdue raids land at once); the gains
    // must not be anywhere near 9x (= 72 hours of ticks) apart.
    const gain = (s: GameState) => s.domain.report.gold + s.domain.report.dew * 1000;
    expect(gain(a)).toBeGreaterThan(0);
    expect(gain(a) / gain(c)).toBeGreaterThan(0.25);
    expect(gain(a) / gain(c)).toBeLessThan(4);
  });

  it("the session keeps the domain running, and it works while the game is closed", () => {
    let now = NOW;
    const store = new MemorySaveStore();
    const se = new Session(store, () => now, 1);
    se.state.maxCleared = 40; se.state.cleared = 40;
    now += 10_000; se.update(0.1);
    expect(se.state.domain.plots.every((p) => p.vein)).toBe(true);
    station(se.state, now, 0, ["kid1", "kid2"]);
    for (const n of se.state.domain.nbrs) n.nextAct = Number.MAX_SAFE_INTEGER;
    const left = se.state.domain.plots[0]!.vein!.left;
    se.save();
    now += 60_000;
    const back = new Session(store, () => now, 1);
    const p = back.state.domain.plots[0]!;
    expect(!p.vein || p.vein.left < left).toBe(true);
  });

  it("a v9 save gains an empty domain; hostile domain rows are cleaned", () => {
    const s = home();
    const v9 = JSON.parse(serialize(s)); v9.version = 9; delete v9.domain; delete v9.duel;
    const back = deserialize(JSON.stringify(v9), NOW)!;
    expect(back.version).toBe(11);
    expect(back.domain.plots).toHaveLength(6);
    expect(back.domain.lv).toBe(1);

    station(s, NOW, 0, ["kid1"]);
    const h = JSON.parse(serialize(s));
    h.domain.lv = 999; h.domain.exp = 1e9; h.domain.raids = -5; h.domain.wards = "x"; h.domain.ward = NOW + 1e12;
    h.domain.plots[0].units = ["kid1", "kid1", "nobody", "<img>", 7]; h.domain.plots[1] = null; h.domain.plots[2].vein = { kind: "gold", grade: 99 };
    h.domain.plots[3].foe = { by: 77, power: 1e9 }; h.domain.nbrs[0].mood = 1e9; h.domain.nbrs[1] = "x";
    h.domain.inc = [{ by: 9, plot: 99, power: -3, at: 1e18 }, null, "x"];
    h.domain.log = [{ at: 1, kind: "<script>", text: "x".repeat(999) }, 5];
    h.domain.frag = { ticket: 500, jade: -3 }; h.domain.shock = { kid1: 1e18, "<b>": 5 };
    const c = deserialize(JSON.stringify(h), NOW)!;
    expect(c.domain.lv).toBe(DOMAIN.maxLv);
    expect(c.domain.raids).toBe(0); expect(c.domain.wards).toBe(0);
    expect(c.domain.ward).toBeLessThanOrEqual(NOW + DOMAIN.wardMs * 4);
    expect(c.domain.plots[0]!.units).toEqual(["kid1"]);
    expect(c.domain.plots).toHaveLength(6);
    expect(c.domain.plots[2]!.vein).toBeNull();
    expect(c.domain.plots[3]!.foe?.by ?? 0).toBeLessThan(NEIGHBORS.length);
    expect(c.domain.nbrs[0]!.mood).toBe(100);
    expect(c.domain.nbrs).toHaveLength(NEIGHBORS.length);
    expect(c.domain.inc.every((x) => x.power >= 1 && x.at <= NOW + DOMAIN.counterDelayMs[1] && (x.plot ?? 0) < 6)).toBe(true);
    expect(c.domain.log[0]!.kind).toBe("info"); expect(c.domain.log[0]!.text.length).toBeLessThanOrEqual(200);
    expect(c.domain.frag.ticket).toBeLessThan(1); expect(c.domain.frag.jade).toBe(0);
    expect(Object.keys(c.domain.shock)).toEqual(["kid1"]);
    expect(c.domain.shock.kid1).toBeLessThanOrEqual(NOW + DOMAIN.shockMs);
    // and it still runs
    advance(c, NOW + 600_000);
    expect(sumPower(c, c.domain.plots[0]!.units)).toBeGreaterThanOrEqual(0);
    recall(c, NOW + 600_000, "kid1");
    expect(whereIs(c.domain, "kid1")).toBeNull();
  });
});
