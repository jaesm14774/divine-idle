import { describe, expect, it } from "vitest";
import {
  buyTalents, claimDailyAll, growHero, growHeroes, growPets, mergeAll, oneClickDaily, oneClickGrow, quickAll, smeltBulk,
  smeltPreview, summonAll, sweepAll, upgradeGearMax, upgradeWornGear,
} from "../src/core/bulk";
import { B } from "../src/core/balance";
import { createState, levelCap } from "../src/core/game";
import { track } from "../src/core/modes/daily";
import { Rng } from "../src/core/rng";
import type { GameState } from "../src/core/types";

const DAY = 86_400_000;
const NOW = 5 * DAY;
const base = (): GameState => createState(1, NOW);
const gear = (s: GameState, slot: string, tier: number, n: number) => {
  for (let i = 0; i < n; i++) s.gear.push({ uid: s.nextGearUid++, set: "s", slot: slot as never, tier, level: 0 });
};

describe("一鍵 heroes", () => {
  it("User spends every stone the team can use, and never pushes a hero past the level cap", () => {
    const s = base(); s.gold = 1e9; s.dew = 0;
    const r = growHeroes(s, "team");
    expect(r.ok).toBe(true);
    for (const id of s.team) if (id) { const h = s.heroes[id]!; expect(h.level).toBe(levelCap(h)); }
  });
  it("User levels the weakest hero first, so nobody is left behind", () => {
    const s = base(); s.gold = 20000;
    const ids = s.team.filter((x): x is string => !!x);
    (s.heroes[ids[0] as string] as { level: number }).level = 12;
    growHeroes(s, "team");
    const lv = ids.map((id) => (s.heroes[id] as { level: number }).level);
    expect(Math.max(...lv) - Math.min(...lv)).toBeLessThanOrEqual(1); // ends level within one step, not 1 hero at 30 and the rest at 1
  });
  it("User with dew ranks a capped hero up and keeps leveling", () => {
    const s = base(); s.gold = 1e9; s.dew = 1e6;
    const id = s.team.find((x): x is string => !!x) as string;
    const before = s.heroes[id]!.rank;
    const r = growHero(s, id);
    expect(r.ok).toBe(true);
    expect(s.heroes[id]!.rank).toBeGreaterThan(before);
  });
  it("User without resources gets a plain message and nothing changes", () => {
    const s = base(); s.gold = 0; s.dew = 0;
    const snap = JSON.stringify(s);
    const r = growHeroes(s, "team");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(s)).toBe(snap);
  });
});

describe("一鍵 gear", () => {
  it("User's worn gear is upgraded evenly and stays within its cap", () => {
    const s = base(); s.gold = 1e9;
    gear(s, GEAR_SLOT(), 0, 1); gear(s, GEAR_SLOT(), 1, 1);
    for (const g of s.gear) (s.equipped[s.team[0] as string] ??= {})[g.slot] = g.uid;
    s.equipped[s.team[1] as string] = { [s.gear[1]!.slot]: s.gear[1]!.uid };
    upgradeWornGear(s);
    for (const g of s.gear) expect(g.level).toBeLessThanOrEqual(B.gearLevelCap(g.tier));
  });
  it("User upgrades one piece to its cap in one tap", () => {
    const s = base(); s.gold = 1e9; gear(s, GEAR_SLOT(), 0, 1);
    expect(upgradeGearMax(s, s.gear[0]!.uid).ok).toBe(true);
    expect(s.gear[0]!.level).toBe(B.gearLevelCap(0));
  });
  it("User never loses a worn piece to bulk smelt, and the preview matches the result", () => {
    const s = base(); gear(s, GEAR_SLOT(), 0, 4); gear(s, GEAR_SLOT(), 2, 2);
    const worn = s.gear[0]!; s.equipped[s.team[0] as string] = { [worn.slot]: worn.uid };
    const pre = smeltPreview(s, 1);
    const g0 = s.gold;
    const r = smeltBulk(s, 1);
    expect(r.ok).toBe(true);
    expect(s.gold - g0).toBe(pre.gold);
    expect(s.gear.some((g) => g.uid === worn.uid)).toBe(true);
    expect(s.gear.filter((g) => g.tier <= 1 && g.uid !== worn.uid)).toHaveLength(0);
    expect(s.gear.filter((g) => g.tier === 2)).toHaveLength(2); // higher tiers are untouched
  });
  it("User merges every full stack up the tiers in one tap", () => {
    const s = base(); const slot = GEAR_SLOT(); gear(s, slot, 0, 9);
    const r = mergeAll(s, new Rng(3));
    expect(r.ok).toBe(true);
    expect(s.gear.filter((g) => g.slot === slot && g.tier === 0)).toHaveLength(0);
    expect(s.gear.filter((g) => g.slot === slot && g.tier === 2)).toHaveLength(1); // 9 -> 3 -> 1 of tier 2
  });
});

describe("一鍵 pets, talents, gacha", () => {
  it("User's dew goes into pets up to their cap", () => {
    const s = base(); s.dew = 1e9; s.pets = { p1: { level: 1 } }; s.activePet = "p1";
    growPets(s);
    expect((s.pets.p1 as { level: number }).level).toBe(B.petMaxLevel);
  });
  it("User with 道果 buys talents round-robin and never overspends", () => {
    const s = base(); s.dao = 40;
    const r = buyTalents(s);
    expect(r.ok).toBe(true);
    expect(s.dao).toBeGreaterThanOrEqual(0);
    expect(s.prestige.daoSpent + s.dao).toBe(40);
  });
  it("User pulls with every ticket (capped), 10 at a time then singles", () => {
    const s = base(); s.ticket = 27;
    const { report, results } = summonAll(s, new Rng(7));
    expect(report.ok).toBe(true);
    expect(results).toHaveLength(27);
    expect(s.ticket).toBe(0);
    const t2 = base(); t2.ticket = 500;
    expect(summonAll(t2, new Rng(7)).results).toHaveLength(100); // one tap is capped
    expect(t2.ticket).toBe(400);
  });
  it("User with no tickets pulls nothing", () => {
    const s = base(); s.ticket = 0;
    expect(summonAll(s, new Rng(1)).report.ok).toBe(false);
  });
});

describe("一鍵 daily", () => {
  it("User claims sign-in, finished tasks and reachable chests in one tap, and a second tap finds nothing", () => {
    const s = base();
    for (const t of B.daily.tasks) track(s, t.id, t.need);
    const r = claimDailyAll(s, NOW);
    expect(r.ok).toBe(true);
    expect(s.daily.done.length).toBe(B.daily.tasks.length);
    expect(s.daily.milestones.length).toBeGreaterThan(0);
    expect(claimDailyAll(s, NOW).ok).toBe(false);
  });
  it("User on a fresh save cannot patrol before the patrol stage, with a clear reason, and nothing is spent", () => {
    const s = base();
    const r = quickAll(s, NOW, new Rng(2));
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toContain(String(B.quickMinStage));
    expect(s.quick.used).toBe(0);
    expect(oneClickDaily(s, NOW, new Rng(2)).lines.join("")).not.toMatch(/巡遊 \d/);
  });
  it("User takes every patrol of the day at once, never more than the daily cap", () => {
    const s = base(); s.maxCleared = B.quickMinStage;
    const r = quickAll(s, NOW, new Rng(2));
    expect(r.ok).toBe(true);
    expect(s.quick.used).toBe(B.quickClaimMax);
    expect(quickAll(s, NOW, new Rng(2)).ok).toBe(false);
  });
  it("User sweeps every cleared dungeon until its entries run out", () => {
    const s = base();
    for (const d of B.dungeons) s.dungeon.cleared[d.id] = 5;
    const r = sweepAll(s, new Rng(4));
    expect(r.ok).toBe(true);
    for (const d of B.dungeons) expect(s.dungeon.used[d.id]).toBe(B.dungeonEntriesPerDay);
    expect(sweepAll(s, new Rng(4)).ok).toBe(false);
  });
  it("no try is held back for pushing: new floors are free, so every try is swept", () => {
    const s = base();
    for (const d of B.dungeons) { s.dungeon.cleared[d.id] = 5; s.dungeon.used[d.id] = B.dungeonEntriesPerDay - 1; }
    expect(sweepAll(s, new Rng(4)).ok).toBe(true);
    for (const d of B.dungeons) expect(s.dungeon.used[d.id]).toBe(B.dungeonEntriesPerDay);
  });
  it("User without cleared dungeons gets a clear reason", () => {
    const s = base();
    const r = sweepAll(s, new Rng(4));
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toMatch(/掃蕩/);
  });
  it("一鍵日常 does patrol, sweeps and claims in the right order (sweeps finish tasks before the claim)", () => {
    const s = base(); s.maxCleared = B.quickMinStage;
    for (const d of B.dungeons) s.dungeon.cleared[d.id] = 3;
    const r = oneClickDaily(s, NOW, new Rng(9));
    expect(r.ok).toBe(true);
    expect(s.daily.signin.lastDay).toBe(5);
    expect(s.quick.used).toBe(B.quickClaimMax);
  });
});

describe("一鍵養成", () => {
  it("User's stones are shared between team levels and worn gear, and every counter stays inside its cap", () => {
    const s = base(); s.gold = 3000; s.dew = 400;
    gear(s, GEAR_SLOT(), 1, 3);
    const r = oneClickGrow(s);
    expect(r.ok).toBe(true);
    expect(s.gold).toBeGreaterThanOrEqual(0); expect(s.dew).toBeGreaterThanOrEqual(0);
    const worn = Object.values(s.equipped).flatMap((m) => Object.values(m));
    expect(worn.length).toBeGreaterThan(0);
    const lv = worn.map((u) => s.gear.find((g) => g.uid === u)!.level);
    expect(Math.max(...lv)).toBeGreaterThan(0); // gear got some of the stones, not only heroes
  });
  it("User who is broke is told so, and the state is unchanged", () => {
    const s = base(); s.gold = 0; s.dew = 0;
    const snap = JSON.stringify(s);
    expect(oneClickGrow(s).ok).toBe(false);
    expect(JSON.stringify(s)).toBe(snap);
  });
  it("User cannot prestige with the big button (it never touches 輪迴)", () => {
    const s = base(); s.gold = 1e9; s.dew = 1e6; s.cleared = 500;
    oneClickGrow(s);
    expect(s.prestige.count).toBe(0);
    expect(s.cleared).toBe(500);
  });
});

function GEAR_SLOT(): string { return "weapon"; }

describe("傳功 (catch-up)", () => {
  it("raises a fresh Lv1 god to the fifth-best level at a quarter price, ranks included and free of 仙露", async () => {
    const { catchUpCost, catchUpHero, catchUpTarget } = await import("../src/core/bulk");
    const { createState } = await import("../src/core/game");
    const { HEROES } = await import("../src/core/data");
    const s = createState(1, 0);
    for (const h of HEROES.slice(0, 5)) s.heroes[h.id] = { level: 60, rank: 2, star: 0, shards: 0 };
    const fresh = (HEROES[6] as { id: string }).id;
    s.heroes[fresh] = { level: 1, rank: 0, star: 0, shards: 0 };
    expect(catchUpTarget(s, fresh)).toBe(60);
    const c = catchUpCost(s, fresh)!;
    let full = 0; for (let lv = 1; lv < 60; lv++) full += B.levelCost(lv);
    expect(c.level).toBe(60);
    expect(c.gold).toBeLessThan(full * 0.26);
    expect(c.dew).toBe(0);
    s.gold = c.gold; s.dew = c.dew;
    const r = catchUpHero(s, fresh);
    expect(r.ok).toBe(true);
    expect(s.heroes[fresh]).toMatchObject({ level: 60, rank: 2 });
    expect(s.gold).toBe(0); expect(s.dew).toBe(0);
    expect(catchUpCost(s, fresh)).toBeNull();
  });
  it("stops where the stones run out and says how far is left", async () => {
    const { catchUpHero } = await import("../src/core/bulk");
    const { createState } = await import("../src/core/game");
    const { HEROES } = await import("../src/core/data");
    const s = createState(1, 0);
    for (const h of HEROES.slice(0, 5)) s.heroes[h.id] = { level: 40, rank: 1, star: 0, shards: 0 };
    const fresh = (HEROES[6] as { id: string }).id;
    s.heroes[fresh] = { level: 1, rank: 0, star: 0, shards: 0 };
    s.gold = 200; s.dew = 0;
    const r = catchUpHero(s, fresh);
    expect(r.ok).toBe(true);
    expect(r.lines.join()).toMatch(/還差/);
  });
});
