// Exports golden cross-engine parity fixtures from the canonical TypeScript core (src/core/)
// so Godot 4's headless test suite verifies exact formula, RNG, and SAVE_VERSION=11 compatibility.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = join(root, "godot", "tests", "parity_fixtures.json");

export async function exportParityFixtures({ silent = false } = {}) {
  const entrySource = `
    import { Rng } from "./src/core/rng.ts";
    import { B } from "./src/core/balance.ts";
    import {
      calcDamage, daoCurve, enemyStats, heroStats, reduction, teamPower,
    } from "./src/core/formulas.ts";
    import { createState } from "./src/core/game.ts";
    import { serialize } from "./src/core/save.ts";

    const seeds = [20261114, 1, 0xdeadbeef];
    const rngVectors = seeds.map((seed) => {
      const r = new Rng(seed);
      const floats = [];
      for (let i = 0; i < 50; i++) floats.push(r.next());
      const ranges = [];
      for (let i = 0; i < 20; i++) ranges.push(r.int(1, 100));
      const u32s = [];
      for (let i = 0; i < 20; i++) u32s.push(r.nextInt());
      return { seed, floats, ranges, u32s, finalState: r.state };
    });

    const fixedNow = 1766200000000;
    const starter = createState(20261114, fixedNow);

    const midgame = createState(998877, fixedNow);
    midgame.stage = 85;
    midgame.cleared = 84;
    midgame.maxCleared = 84;
    midgame.gold = 250000;
    midgame.dew = 3500;
    midgame.ticket = 25;
    midgame.dao = 60;
    midgame.prestige.daoSpent = 45;
    midgame.prestige.incense = 3;
    midgame.prestige.talents = { t_atk: 5, t_hp: 4, t_gold: 3 };
    midgame.heroes.h_yunjie = { level: 45, star: 2, rank: 2, shards: 15, stance: 1, investedGold: 50000, investedDew: 200 };
    midgame.heroes.h_wukong = { level: 60, star: 3, rank: 3, shards: 4, stance: 2, investedGold: 120000, investedDew: 600 };
    midgame.heroes.h_guanyin = { level: 55, star: 2, rank: 2, shards: 8, stance: 1, investedGold: 90000, investedDew: 300 };
    midgame.heroes.h_zeus = { level: 50, star: 1, rank: 2, shards: 12, stance: 0, investedGold: 70000, investedDew: 250 };
    midgame.heroes.h_laojun = { level: 52, star: 2, rank: 2, shards: 0, stance: 1, investedGold: 80000, investedDew: 280 };
    midgame.team = ["h_yunjie", "h_wukong", "h_guanyin", "h_zeus", "h_laojun"];
    midgame.gear = [
      { uid: 1, set: "tiangang", slot: "weapon", tier: 2, level: 8 },
      { uid: 2, set: "tiangang", slot: "charm", tier: 2, level: 6 },
      { uid: 3, set: "tiangang", slot: "armor", tier: 2, level: 6 },
      { uid: 4, set: "tiangang", slot: "ring", tier: 2, level: 8 },
    ];
    midgame.equipped = { h_wukong: { weapon: 1, charm: 2, armor: 3, ring: 4 } };
    midgame.nextGearUid = 5;
    midgame.pets = { p_qilin: { level: 25 } };
    midgame.activePet = "p_qilin";
    midgame.mounts = { m_cloud: { level: 15 }, m_lotus: { level: 10 } };
    midgame.codex = { claimed: ["cx_all_6", "cx_ssr_3"] };

    const formulaVectors = {
      stageScales: [1, 10, 30, 60, 120, 240, 300].map((s) => ({ stage: s, value: B.stageScale(s) })),
      levelCosts: [1, 10, 50, 100, 199].map((lv) => ({ lv, value: B.levelCost(lv) })),
      incenseCosts: [0, 1, 5, 20].map((lv) => ({ lv, value: B.incenseCost(lv) })),
      daoCurves: [0, 50, 100, 400, 10000].map((d) => ({ dao: d, value: daoCurve(d) })),
      reductions: [
        { def: 0, atk: 100, value: reduction(0, 100) },
        { def: 150, atk: 100, value: reduction(150, 100) },
        { def: 9000, atk: 100, value: reduction(9000, 100) },
      ],
      damages: [
        { atk: 500, coef: 1.8, def: 200, dmgPct: 0.25, advMult: 1.2, crit: false, critDmg: 1.5, defMod: 0, value: calcDamage({ atk: 500, coef: 1.8, def: 200, dmgPct: 0.25, advMult: 1.2, crit: false, critDmg: 1.5, defMod: 0 }) },
        { atk: 1200, coef: 2.4, def: 450, dmgPct: 0.35, advMult: 0.85, crit: true, critDmg: 1.85, defMod: -0.2, value: calcDamage({ atk: 1200, coef: 2.4, def: 450, dmgPct: 0.35, advMult: 0.85, crit: true, critDmg: 1.85, defMod: -0.2 }) },
      ],
      enemies: [
        { arch: "swarm", stage: 1, stats: enemyStats("swarm", 1) },
        { arch: "brute", stage: 45, stats: enemyStats("brute", 45) },
        { arch: "boss", stage: 240, stats: enemyStats("boss", 240) },
      ],
      starterPower: teamPower(starter),
      starterHeroStats: {
        h_yunjie: heroStats(starter, "h_yunjie"),
        h_puti: heroStats(starter, "h_puti"),
        h_yecha: heroStats(starter, "h_yecha"),
      },
      midgamePower: teamPower(midgame),
      midgameHeroStats: {
        h_wukong: heroStats(midgame, "h_wukong"),
        h_guanyin: heroStats(midgame, "h_guanyin"),
        h_zeus: heroStats(midgame, "h_zeus"),
      },
    };

    export const fixtures = {
      generatedAt: fixedNow,
      rngVectors,
      formulaVectors,
      starterSaveJson: serialize(starter),
      midgameSaveJson: serialize(midgame),
    };
  `;

  const result = await build({
    stdin: { contents: entrySource, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
  });
  const code = result.outputFiles[0].text;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(mod.fixtures, null, 2)}\n`, "utf8");
  if (!silent) {
    console.log(`parity-fixtures: wrote ${outPath} (starterPower=${mod.fixtures.formulaVectors.starterPower}, midgamePower=${mod.fixtures.formulaVectors.midgamePower})`);
  }
  return mod.fixtures;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) {
  await exportParityFixtures();
}
