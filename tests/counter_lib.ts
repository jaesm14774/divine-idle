// Shared helpers for the counter-play evidence: build a custom monster gauntlet (so any trait can be tested at any strength),
// run one fixed team against it with different tactics / compositions, and count wins over several seeds.
import { Battle, type BattleSetup, type FoeSpec } from "../src/core/battle";
import { enemyById } from "../src/core/data";
import { createState } from "../src/core/game";
import { BLESS_FACTIONS } from "../src/core/blessing";
import { HEROES } from "../src/core/data";
import { enemyStats, teamPower } from "../src/core/formulas";
import { Rng } from "../src/core/rng";
import { TRAIT_OF } from "../src/core/traits";
import type { FocusPolicy } from "../src/core/types";

export type Tac = { focus: FocusPolicy; holdStun: boolean };
export const FRONT: Tac = { focus: "front", holdStun: false };

/** same-rarity-ish teams used by the tests (the first seat is the front-liner) */
export const SINGLE = ["h_lingui", "h_leiding", "h_banruo", "h_puti", "h_yunjie"];
export const AOE = ["h_lingui", "h_yujian", "h_fenyu", "h_fulu", "h_yunjie"];

export function team(comp: string[], level: number, tac: Tac = FRONT) {
  const s = createState(1, 0);
  s.heroes = {}; s.team = [null, null, null, null, null];
  comp.forEach((id, i) => { s.heroes[id] = { level, star: 0, rank: Math.min(9, Math.floor(level / 10)), shards: 0 }; s.team[i] = id; });
  s.tactic = { ...tac };
  // 每日祝福 depends on the calendar day: pin the day to one whose blessed faction is not in this team, so a tactic comparison never depends on today's date
  const used = new Set(comp.map((id) => HEROES.find((h) => h.id === id)?.faction));
  const free = BLESS_FACTIONS.findIndex((f) => !used.has(f));
  s.daily.day = free >= 0 ? free : 0;
  return s;
}

/** monsters of the given ids (one string of ids per wave) at the strength of campaign stage `statStage` */
export function gauntlet(waves: string[][], statStage: number, limit = 60): BattleSetup {
  const spec = (id: string): FoeSpec => {
    const d = enemyById.get(id)!;
    return { defId: id, name: d.name, faction: d.faction, arch: d.arch, role: d.arch, stats: enemyStats(d.arch, statStage), img: "enemies", skill: null };
  };
  return { waves: waves.map((w) => w.map(spec)), limit, bgId: "", label: "test" };
}

export function winCount(setup: BattleSetup, comp: string[], level: number, tac: Tac, seeds = 12): number {
  let w = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const b = new Battle(team(comp, level, tac), 1, new Rng(seed), { ...setup, waves: setup.waves.map((x) => x.map((f) => ({ ...f, stats: { ...f.stats } }))) });
    if (b.runToEnd() === "win") w++;
  }
  return w;
}

/** level at which `comp` has (about) the given team power */
export function matchLevel(comp: string[], power: number): number {
  let best = 1, bd = Infinity;
  for (let l = 1; l <= 100; l++) { const d = Math.abs(teamPower(team(comp, l)) - power); if (d < bd) { bd = d; best = l; } }
  return best;
}
export const power = (comp: string[], level: number) => teamPower(team(comp, level));

/** run `fn` as if no monster had a trait (the control for "is this gap caused by the trait?") */
export function withoutTraits<T>(fn: () => T): T {
  const saved = { ...TRAIT_OF };
  for (const k of Object.keys(TRAIT_OF)) delete TRAIT_OF[k];
  try { return fn(); } finally { Object.assign(TRAIT_OF, saved); }
}
