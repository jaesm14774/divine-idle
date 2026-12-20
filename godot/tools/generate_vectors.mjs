// Golden-vector generator for the Godot slice (stage 0).
//
// Executes the real TypeScript core in src/core and writes language-neutral
// expected values to godot/tests/vectors/golden.json. Nothing here is
// hand-computed or re-implemented: every number comes from importing and
// calling the TS modules.
//
// Run from the repo root (Node >= 22.12, no dependencies to install):
//   node --experimental-transform-types --no-warnings godot/tools/generate_vectors.mjs
//
// How it works without touching package.json: Node's built-in type
// transformation strips/transforms the TS, and a tiny resolve hook below
// maps the repo's extensionless imports ("./balance") and bare JSON imports
// ("../data/heroes.json") to real files. No npm install, no network.
//
// Regenerate whenever src/core balance/battle/save behaviour changes, and
// review the golden.json diff like a balance change: it IS one.

import { register } from "node:module";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const loader = `
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const base = new URL(specifier, context.parentURL);
    for (const cand of [base.href + ".ts", base.href + ".json", base.href]) {
      try {
        if (existsSync(fileURLToPath(cand))) {
          return { url: cand, shortCircuit: true,
                   importAttributes: cand.endsWith(".json") ? { type: "json" } : undefined };
        }
      } catch {}
    }
  }
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(loader));

const here = dirname(fileURLToPath(import.meta.url)); // godot/tools
const repoRoot = join(here, "..", "..");
const core = (name) => import(join(repoRoot, "src/core", name));

const { Rng } = await core("rng.ts");
const { B, BEATS } = await core("balance.ts");
const F = await core("formulas.ts");
const G = await core("game.ts");
const S = await core("save.ts");
const { Battle } = await core("battle.ts");

const vectors = {
  provenance: {
    generated_by: "godot/tools/generate_vectors.mjs executing src/core TypeScript",
    source_commit: "a8525569e05a8f46ad41a227e7ee8dc50d9849fd",
    rerun: "node --experimental-transform-types --no-warnings godot/tools/generate_vectors.mjs",
    note: "battle_ts is the full TS battle result recorded as the parity target; the Godot slice battle is a subset and is NOT expected to match it yet.",
  },
  rng: [1, 99, 123456789].map((seed) => {
    const r = new Rng(seed);
    const next = Array.from({ length: 8 }, () => r.next());
    return { seed, next, state_after: r.state };
  }),
  formulas: {
    stage_scale: [1, 2, 10, 30, 60, 240, 300].map((n) => [n, B.stageScale(n)]),
    gold_per_kill: [1, 10, 30, 60, 240].map((n) => [n, B.goldPerKill(n)]),
    level_cost: [1, 2, 10, 20, 100, 200].map((n) => [n, B.levelCost(n)]),
    rank_cost_dew: [0, 1, 5, 9].map((n) => [n, B.rankCostDew(n)]),
    dao_total: [0, 15, 30, 60, 240].map((n) => [n, B.daoTotal(n)]),
    base_stat: [
      ["guard", "R", 1, 0], ["striker", "SR", 20, 2], ["support", "SSR", 100, 5], ["controller", "R", 7, 1],
    ].map(([role, rarity, level, star]) => ({ role, rarity, level, star, ...F.baseStat(role, rarity, level, star) })),
    enemy_stats: [["swarm", 1], ["brute", 10], ["caster", 30], ["boss", 30], ["boss", 240]]
      .map(([arch, stage]) => ({ arch, stage, ...F.enemyStats(arch, stage) })),
    calc_damage: [
      { atk: 120, coef: 1, def: 30, dmgPct: 0, advMult: 1, crit: false, critDmg: 1.5 },
      { atk: 120, coef: 2.4, def: 300, dmgPct: 0.25, advMult: 1.2, crit: true, critDmg: 1.8 },
      { atk: 50, coef: 0.7, def: 10000, dmgPct: 0, advMult: 0.85, crit: false, critDmg: 1.5 },
      { atk: 1000, coef: 1, def: 0, dmgPct: 0, advMult: 1, crit: false, critDmg: 1.5 },
    ].map((i) => ({ in: i, out: F.calcDamage(i) })),
    faction: [["tian", "you"], ["you", "tian"], ["fan", "tian"], ["yao", "tian"], ["xuan", "xuan"]]
      .map(([a, b]) => [a, b, F.faction(a, b)]),
    attack_interval: [50, 90, 100, 105, 200].map((spd) => [spd, F.attackInterval(spd)]),
    beats: BEATS,
  },
  economy: (() => {
    const s = G.createState(1, 0);
    s.gold = 1000;
    const r = G.levelUpHero(s, "h_yunjie", 10);
    return {
      seed: 1, now_ms: 0, hero: "h_yunjie", times: 10, gold_before: 1000,
      ok: r.ok, levels: r.ok ? r.value : 0,
      gold_after: s.gold, level_after: s.heroes.h_yunjie.level,
    };
  })(),
  offline: [
    { label: "2h_stage1", seed: 5, now_ms: 0, cleared: 0, away_ms: 2 * 3600 * 1000 },
    { label: "8h_cleared30", seed: 5, now_ms: 0, cleared: 30, away_ms: 8 * 3600 * 1000 },
    { label: "24h_capped_cleared30", seed: 42, now_ms: 1000000, cleared: 30, away_ms: 24 * 3600 * 1000 },
    { label: "rewound_clock", seed: 5, now_ms: 1000000, cleared: 30, away_ms: -3600 * 1000 },
    { label: "under_60s", seed: 5, now_ms: 0, cleared: 30, away_ms: 30 * 1000 },
  ].map((row) => {
    const s = G.createState(row.seed, row.now_ms);
    s.cleared = row.cleared;
    s.maxCleared = row.cleared;
    const rng = new Rng(row.seed);
    const reward = G.applyOffline(s, row.now_ms + row.away_ms, rng);
    return {
      ...row,
      expect_null: reward === null,
      ...(reward === null ? {} : {
        gold: reward.gold, dew: reward.dew, ticket: reward.ticket, gear: reward.gear,
        smelted: reward.smelted, seconds: reward.seconds, away: reward.away, capped: reward.capped,
      }),
      rng_state_after: rng.state,
      gold_balance_after: s.gold,
      gear_owned_after: s.gear.length,
    };
  }),
  save_normalize: (() => {
    const input = {
      version: 1, rngState: 777, savedAt: 5000,
      gold: -50, dew: 12.9, ticket: "30", stage: 0, cleared: 45, maxCleared: 40,
      heroes: {
        h_yunjie: { level: 999, star: 9, rank: 0, shards: -3, stance: 7 },
        h_puti: { level: 10, star: 1, rank: 1, shards: 5, stance: 1, investedGold: 123, investedDew: 4 },
        h_not_a_hero: { level: 5 },
      },
      team: ["h_yunjie", "h_yunjie", "h_not_a_hero", "h_puti", null],
    };
    const now = 100000;
    const s = S.normalize(structuredClone(input), now);
    // Only the fields the Godot slice owns, renamed to slice naming. The full
    // v11 normalize covers every mode; that port is future work, pinned here
    // field by field as it lands.
    return {
      input, now_ms: now,
      expect: {
        gold: s.gold, dew: Math.floor(s.dew), ticket: Math.floor(s.ticket),
        stage: s.stage, cleared: s.cleared, max_cleared: s.maxCleared,
        saved_at_ms: s.savedAt,
        heroes: Object.fromEntries(Object.entries(s.heroes).map(([id, h]) => [id, {
          level: h.level, star: h.star, rank: h.rank, shards: h.shards, stance: h.stance ?? 0,
          invested_gold: h.investedGold ?? 0, invested_dew: h.investedDew ?? 0,
        }])),
        team: s.team,
      },
    };
  })(),
  battle_ts: (() => {
    const s = G.createState(7, 0);
    const b = new Battle(s, 3, new Rng(99));
    const result = b.runToEnd();
    return {
      stage: 3, seed: 99, team: s.team.filter(Boolean),
      result, t: Math.round(b.t * 10) / 10, kills: b.kills,
      events: b.events.length, dmg_dealt: b.dmgDealt,
    };
  })(),
  bot_curve_ts: (() => {
    // Short idle-economy curve: 12 hourly offline settlements at cleared=30,
    // levelling the team whenever gold allows. This is the slice-comparable
    // subset of the balance bot (no battles/summon/shop), so the Godot side
    // can be diffed exactly; full bot parity needs the full core.
    const s = G.createState(11, 0);
    s.cleared = 30;
    s.maxCleared = 30;
    const rng = new Rng(11);
    const points = [];
    for (let hour = 1; hour <= 12; hour++) {
      G.applyOffline(s, hour * 3600 * 1000, rng);
      for (const id of s.team.filter(Boolean)) G.levelUpHero(s, id, 100);
      points.push({
        hour, gold: s.gold, dew: s.dew, ticket: s.ticket, gear: s.gear.length,
        levels: s.team.filter(Boolean).map((id) => s.heroes[id].level),
      });
    }
    return { seed: 11, cleared: 30, points };
  })(),
};

const out = join(here, "..", "tests", "vectors", "golden.json");
writeFileSync(out, JSON.stringify(vectors, null, 2) + "\n");
console.log("wrote", out);
console.log("battle_ts", vectors.battle_ts);
console.log("bot_curve last", vectors.bot_curve_ts.points.at(-1));
