// Fixes from the eighth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, refineCost } from "../src/core/game";
import { dewReserve, oneClickGrow, refineTeam, sweepAll } from "../src/core/bulk";
import { growthAdvice } from "../src/core/advisor";
import { catchUpFields } from "../src/core/autoteam";
import { buyAll, itemDew, shopById } from "../src/core/modes/shop";
import { idleRatePerHour } from "../src/core/formulas";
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
  }, 60_000);

  it("offers nothing when today's set-up already wins nearly every fight", async () => {
    const { benchPlan } = await import("../src/core/autoteam");
    const s = createState(3, 0);
    const plan = { stage: 1, team: s.team, formation: s.formation, focus: s.tactic.focus, wins: 11, tries: 12 };
    expect(benchPlan(s, { now: plan, best: plan })).toBeNull();
  });
});
