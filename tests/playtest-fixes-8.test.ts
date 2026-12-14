// Fixes from the eighth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, prestige, rebirthBoost, rebirthWorth, refineCost } from "../src/core/game";
import { deserialize, serialize } from "../src/core/save";
import { dewReserve, oneClickGrow, refineTeam, sweepAll } from "../src/core/bulk";
import { growthAdvice } from "../src/core/advisor";
import { catchUpFields } from "../src/core/autoteam";
import { buyAll, itemDew, shopById } from "../src/core/modes/shop";
import { idleRatePerHour, incomeMult } from "../src/core/formulas";
import { dungeonReward } from "../src/core/modes/dungeon";
import { towerReward } from "../src/core/modes/tower";
import { runReward } from "../src/core/modes/rift";
import { wbTierReward } from "../src/core/modes/worldboss";
import { weeklyTierReward } from "../src/core/modes/weekly";
import { fmtNum } from "../src/core/fmt";
import { HEROES } from "../src/core/data";
import { Rng } from "../src/core/rng";
import { B } from "../src/core/balance";

describe("playtest fixes, round 8", () => {
  it("煉魂 keeps back the 仙露 the next 境界 needs and spends the rest", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.refineOpenStage;
    const ids = s.team.filter((x): x is string => !!x);
    const reserve = dewReserve(s, ids);
    expect(reserve).toBeGreaterThan(0);
    s.dew = reserve + 20_000;
    expect(refineTeam(s, ids, reserve).ok).toBe(true);
    expect(s.dew).toBeGreaterThanOrEqual(reserve);
    for (const id of ids) { const c = refineCost(s, id); if (c) expect(c.dew).toBeGreaterThan(s.dew - reserve); }
    // nothing above the reserve: nothing spent
    const t = createState(3, 0); t.maxCleared = t.cleared = B.refineOpenStage; t.dew = reserve;
    expect(refineTeam(t, ids, reserve).ok).toBe(false);
  });

  it("the stuck card offers 煉魂 before the line-up is topped when 仙露 is spare", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.refineOpenStage; s.gold = 0; s.dew = 200_000;
    expect(growthAdvice(s, 6).map((t) => t.act)).toContain("refineteam");
    const r = oneClickGrow(s, "team");
    expect(r.lines.join()).toContain("仙露煉魂");
  });

  it("仙露包 gives minutes of the player's own 仙露 income, never less than its base", () => {
    const it = shopById.get("s_dew")!;
    const early = createState(3, 0); early.maxCleared = early.cleared = 5;
    expect(itemDew(early, it)).toBeGreaterThanOrEqual(it.dew!);
    const late = createState(3, 0); late.maxCleared = late.cleared = 220;
    expect(itemDew(late, it)).toBe(Math.max(it.dew!, Math.floor(idleRatePerHour(late, 220).dew / 60 * it.minutes)));
    expect(itemDew(late, it)).toBeGreaterThan(it.dew!);
  });

  it("一鍵購買 skips the 法器箱 when the gear bag is full", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 60; s.gold = 1e12;
    const ref = s.gear[0];
    while (s.gear.length < B.gearCap) s.gear.push({ ...(ref ?? { uid: 0, id: "", tier: 1, level: 1 } as never), uid: 900_000 + s.gear.length } as never);
    const r = buyAll(s, 0, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.shop.bought["s_gear"] ?? 0).toBe(0);
  });

  it("傳功 is previewed: a god who still would not make the team is not promised a seat", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 60;
    const weak = HEROES.find((h) => h.rarity === "R" && !s.heroes[h.id])!;
    s.heroes[weak.id] = { level: 1, rank: 0, star: 0, shards: 0 } as never;
    for (const id of s.team) if (id) { s.heroes[id]!.level = 60; s.heroes[id]!.star = 5; }
    s.gold = 1e15; s.dew = 1e9;
    // the line-up is three ★5 Lv60 gods; a fresh ★0 R at the same level does not beat any of them in a full roster
    const full = HEROES.filter((h) => h.rarity === "SSR").slice(0, 3);
    for (const h of full) s.heroes[h.id] = { level: 60, rank: s.heroes[s.team[0]!]!.rank, star: 5, shards: 0 } as never;
    expect(catchUpFields(s, weak.id)).toBe(false);
  });

  it("messages show short numbers", () => {
    expect(fmtNum(33_953_040)).toBe("33.95M");
    const s = createState(3, 0);
    const r = sweepAll(s, new Rng(1));
    expect(r.ok).toBe(false);
  });
});

describe("培養後備 (benchPlan)", () => {
  it("finds a bench god whose 傳功＋煉魂 breaks a wall today's gods cannot", async () => {
    // wall236 was recorded before 站位 (GAME_DESIGN §3.11): with lanes the same five gods break it just by standing differently
    const { LANES } = await import("../src/core/lanes"); LANES.on = false;
    try {
    const fs = await import("node:fs");
    const { normalize } = await import("../src/core/save");
    const { bestPlan, benchPlan, applyPlan } = await import("../src/core/autoteam");
    const { trainBench } = await import("../src/core/bulk");
    const s = normalize(JSON.parse(fs.readFileSync("tests/fixtures/wall236.json", "utf8")), 0);
    const p = bestPlan(s);
    const tr = benchPlan(s, p)!;
    expect(tr).toBeTruthy();
    expect(s.team).not.toContain(tr.id);
    expect(tr.plan.wins).toBeGreaterThanOrEqual(Math.max(p.now.wins, p.best.wins) + 2);
    expect(tr.plan.team).toContain(tr.id);
    const gold = s.gold;
    expect(trainBench(s, tr.id).ok).toBe(true);
    expect(gold - s.gold).toBe(tr.gold);
    applyPlan(s, tr.plan);
    expect(s.team).toContain(tr.id);
    } finally { LANES.on = true; }
  }, 60_000);

  it("offers nothing when today's set-up already wins nearly every fight", async () => {
    const { benchPlan } = await import("../src/core/autoteam");
    const s = createState(3, 0);
    const plan = { stage: 1, team: s.team, formation: s.formation, focus: s.tactic.focus, wins: 11, tries: 12 };
    expect(benchPlan(s, { now: plan, best: plan })).toBeNull();
  });
});

describe("輪迴 hint, round 8", () => {
  it("after two hours stuck, a step of ×1.03 is enough", () => {
    const s = createState(3, 0); s.prestige.best = 150; s.dao = 300;
    let c = 151;
    for (; c < 200; c++) { s.maxCleared = s.cleared = c; const r = rebirthBoost(s), x = (1 + r.after) / (1 + r.before); if (x >= B.rebirthHintLong && x < B.rebirthHintStalled) break; }
    expect(c).toBeLessThan(200);
    s.recordAt = 1_000_000; s.prestige.climb = { at: 0, to: 150, ms: 30 * 60_000 };
    expect(rebirthWorth(s, 1_000_000 + B.rebirthStallMs)).toBe(false);
    expect(rebirthWorth(s, 1_000_000 + B.rebirthLongStallMs)).toBe(true);
    // round 9: only when the last climb back was quick; a slow one (or none on record) keeps the small step quiet
    s.prestige.climb.ms = 10 * 3600_000;
    expect(rebirthWorth(s, 1_000_000 + B.rebirthLongStallMs)).toBe(false);
    delete s.prestige.climb;
    expect(rebirthWorth(s, 1_000_000 + B.rebirthLongStallMs)).toBe(false);
  });

  it("a rebirth records the climb back, and the save keeps it", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 130;
    s.playMs = 5_000;
    expect(prestige(s, 5_000).ok).toBe(true);
    expect(s.prestige.climb).toEqual({ at: 5_000, to: 130 });
    s.prestige.climb!.ms = 600_000;
    const back = deserialize(serialize(s), 10_000);
    expect(back?.prestige.climb).toEqual({ at: 5_000, to: 130, ms: 600_000 });
    const bad = JSON.parse(serialize(s)); bad.prestige.climb = { at: "x" };
    expect(deserialize(JSON.stringify(bad), 10_000)?.prestige.climb).toBeUndefined();
  });

  it("the climb time is set when the new life reaches the old stage", async () => {
    const { Session } = await import("../src/core/session");
    const { MemorySaveStore } = await import("../src/core/save");
    let now = 100_000;
    const se = new Session(new MemorySaveStore(), () => now, 1);
    se.state.prestige.climb = { at: 0, to: 1 };
    // (round 10: the climb counts play time, so hours away between steps do not count)
    for (let i = 0; i < 3000 && se.state.cleared < 1; i++) { now += 100 + (i === 5 ? 5 * 3600_000 : 0); se.update(0.1, 1); }
    expect(se.state.cleared).toBeGreaterThanOrEqual(1);
    expect(se.state.prestige.climb!.ms).toBeGreaterThan(0);
    expect(se.state.prestige.climb!.ms).toBeLessThanOrEqual(se.state.playMs!);
    expect(se.state.prestige.climb!.ms).toBeLessThan(3600_000);
  });
});

describe("late 仙露, round 8", () => {
  it("一鍵養成 sends 仙露 to bench stars once the line-up is at the top level, rank and star", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.refineOpenStage; s.gold = 0;
    for (const id of s.team) if (id) { const h = s.heroes[id]!; h.rank = B.maxRank; h.level = B.rankLevelCap(B.maxRank); h.star = B.maxStar; }
    const bench = HEROES.find((h) => h.rarity === "SSR" && !s.heroes[h.id])!;
    s.heroes[bench.id] = { level: 1, rank: 0, star: 0, shards: 0 } as never;
    s.dew = 100_000;
    const r = oneClickGrow(s, "team");
    expect(s.heroes[bench.id]!.star).toBeGreaterThan(0);
    expect(r.lines.join()).toContain("候補");
  });

  it("side-mode rewards count the player's gold and dew talents, and a maxed dungeon keeps up with the best stage", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 450; s.dungeon.cleared.d_gold = B.dungeonLevels; s.dungeon.cleared.d_dew = B.dungeonLevels;
    const plain = { d: dungeonReward("d_gold", B.dungeonLevels, s).gold, t: towerReward(30, s).gold, r: runReward(s, 10, true).gold, wb: wbTierReward(s, 4).gold, wk: weeklyTierReward(s, 4).gold };
    s.dao = 5000;
    const m = incomeMult(s).gold;
    expect(m).toBeGreaterThan(2);
    const rich = { d: dungeonReward("d_gold", B.dungeonLevels, s).gold, t: towerReward(30, s).gold, r: runReward(s, 10, true).gold, wb: wbTierReward(s, 4).gold, wk: weeklyTierReward(s, 4).gold };
    for (const k of Object.keys(plain) as (keyof typeof plain)[]) expect(rich[k] / plain[k]).toBeCloseTo(m, 1);
    // the last dungeon floor is priced near the best stage, so a sweep stays worth ~20 minutes of idle gold
    const perMin = idleRatePerHour(s, s.maxCleared).gold / 60;
    expect(rich.d / perMin).toBeGreaterThan(15);
    expect(dungeonReward("d_dew", B.dungeonLevels, s).dew / (idleRatePerHour(s, s.maxCleared).dew / 60)).toBeGreaterThan(15);
    // a lower floor still pays its own stage, so pushing floors early keeps its meaning
    expect(dungeonReward("d_gold", 10, s).gold).toBeLessThan(dungeonReward("d_gold", 11, s).gold);
  });

});
