import { describe, expect, it } from "vitest";
import { TRAIT_TOOLS, growthAdvice, heroTools, stageCounters } from "../src/core/advisor";
import { HEROES } from "../src/core/data";
import { stageTraits } from "../src/core/encounters";
import { createState } from "../src/core/game";
import { teamPower } from "../src/core/formulas";
import { TRAITS, type TraitId } from "../src/core/traits";

describe("卡關診斷 (stuck-stage advice)", () => {
  it("User with stones to spend Then the advice ranks real growth actions by the 戰力 they add, without spending anything", () => {
    const s = createState(3, 0); s.gold = 50_000; s.dew = 500;
    const before = JSON.stringify(s);
    const tips = growthAdvice(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(tips.length).toBeGreaterThan(0);
    for (let i = 1; i < tips.length; i++) expect(tips[i - 1]!.gain).toBeGreaterThanOrEqual(tips[i]!.gain);
    expect(tips[0]!.gold + tips[0]!.dew).toBeGreaterThan(0);
  });
  it("User following the top tip Then 戰力 rises by exactly the amount shown", async () => {
    const { growHero } = await import("../src/core/bulk");
    const s = createState(3, 0); s.gold = 50_000; s.dew = 500;
    const tip = growthAdvice(s).find((t) => t.act === "growhero")!;
    const p0 = teamPower(s);
    growHero(s, tip.id);
    expect(teamPower(s) - p0).toBe(tip.gain);
  });
  it("User with no resources Then there is no growth advice", () => {
    const s = createState(3, 0); s.gold = 0; s.dew = 0;
    for (const id of Object.keys(s.heroes)) s.heroes[id]!.shards = 0;
    expect(growthAdvice(s).filter((t) => t.act === "growhero")).toEqual([]);
  });
  it("User facing 屍變 zombies Then only a burn that reaches the front counts, not a back-row assassin's", () => {
    expect(TRAIT_TOOLS.revive).toEqual(["burn"]);
    expect(heroTools("h_yecha").has("dot")).toBe(true);
    expect(heroTools("h_yecha").has("burn")).toBe(false);
    expect(heroTools("h_wuchang").has("burn")).toBe(false);
    for (const id of ["h_nezha", "h_amaterasu", "h_yanluo", "h_fenyu", "h_daji"]) expect(heroTools(id).has("burn"), id).toBe(true);
  });
  it("Every trait with a needed tool names tools that at least one hero in the roster brings", () => {
    for (const [trait, tools] of Object.entries(TRAIT_TOOLS)) {
      expect(TRAITS[trait as TraitId]).toBeDefined();
      for (const tool of tools!) {
        if (tool === "back") continue; // the 後排 tactic always answers it
        expect(HEROES.some((h) => heroTools(h.id).has(tool)), `${trait}/${tool}`).toBe(true);
      }
    }
  });
  it("User stuck on a stage Then each trait line says who answers it, or who on the bench could", () => {
    const s = createState(3, 0);
    for (const h of HEROES) s.heroes[h.id] ??= { level: 1, star: 0, rank: 0, shards: 0 };
    let checked = 0;
    for (let st = 1; st <= 240; st++) {
      for (const c of stageCounters(s, st)) {
        checked++;
        expect(c.tools.length).toBeGreaterThan(0);
        if (!c.have.length && !c.byTactic && !c.tools.includes("back")) expect(c.bench.length).toBeGreaterThan(0);
      }
      expect(stageCounters(s, st).length).toBeLessThanOrEqual(stageTraits(st).length);
    }
    expect(checked).toBeGreaterThan(0);
  });
  it("User who set the 後排 tactic Then traits that ask to hit the back row count as answered", () => {
    const s = createState(3, 0); s.tactic.focus = "back";
    for (let st = 1; st <= 240; st++) for (const c of stageCounters(s, st)) if (c.tools.length === 1 && c.tools[0] === "back") expect(c.byTactic).toBe(true);
  });

  it("User reading counters Then only answers that won more in sim are offered", () => {
    expect(TRAIT_TOOLS.ironhide).toBeUndefined();
    expect(TRAIT_TOOLS.thorns).toBeUndefined();
    expect(TRAIT_TOOLS.poison).toEqual(["cleanse"]);
    expect(TRAIT_TOOLS.frenzy).not.toContain("stun");
    expect(TRAIT_TOOLS.gaze).not.toContain("silence");
    expect(TRAITS.curse.counter).toContain("墮羽使");
  });
});


describe("stage faction lines (round 20)", () => {
  it("names a 天界 god as outmatched where 梵境 monsters dominate, and a 玄門 god on the bench as the answer", async () => {
    const { stageFactionLines } = await import("../src/core/advisor");
    const { stageFactions } = await import("../src/core/encounters");
    const { createState } = await import("../src/core/game");
    const { HEROES } = await import("../src/core/data");
    const stage = 111;
    expect(stageFactions(stage)[0]!.faction).toBe("fan");
    expect(stageFactions(5).length).toBe(0); // 妖魔 only: outside the cycle
    const s = createState(1, 0);
    for (const h of HEROES) s.heroes[h.id] = { level: 50, rank: 1, star: 3, shards: 0 } as never;
    s.team = ["h_chiyan", "h_niumowang", null, null, null];
    const fan = stageFactionLines(s, stage).find((f) => f.faction === "fan")!;
    expect(fan.beats).toBe("tian");
    expect(fan.beatenBy).toBe("xuan");
    expect(fan.hurt).toEqual([HEROES.find((h) => h.id === "h_chiyan")!.name]);
    expect(fan.bench.length).toBeGreaterThan(0);
  });
});

describe("swap reasons (round 20)", () => {
  it("says why a plan swaps gods: faction cycle first, then a missing trait answer", async () => {
    const { swapReasons } = await import("../src/core/advisor");
    const xuan = HEROES.find((h) => h.faction === "xuan")!;
    const chiyan = HEROES.find((h) => h.id === "h_chiyan")!;
    const r = swapReasons(111, [xuan.id], [chiyan.id], [xuan.id, "h_niumowang"]);
    expect(r[0]).toBe(`${chiyan.name}被梵境剋`);
    expect(r[1]).toBe(`${xuan.name}剋梵境`);
    // stage 5 is all 妖魔 (outside the cycle): only a trait answer can be the reason
    expect(swapReasons(5, ["h_niumowang"], ["h_chiyan"], ["h_niumowang"]).every((x) => !x.includes("剋"))).toBe(true);
  });
});
