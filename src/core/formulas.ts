import { blessingFor } from "./blessing";
import { perks } from "./vip";
import { codexBonus } from "./codex";
import { B, BEATS } from "./balance";
import {
  GEAR, MOUNTS, PETS, SKILLS, TALENTS, heroById, petById, setById, skillById, talentById,
} from "./data";
import type { Arch, Faction, GameState, GearItem, Role, Slot, StatKey } from "./types";
import { STAT_FX, teamFx } from "./strategy";
import { GEAR_SET_TRAITS } from "./talents";

export type Bonus = Partial<Record<StatKey, number>>;
const add = (b: Bonus, k: StatKey, v: number) => { b[k] = (b[k] ?? 0) + v; };

export interface UnitStats {
  hp: number; atk: number; def: number; spd: number;
  crit: number; critDmg: number; dmgPct: number; healPct: number; lifesteal: number; reflect: number;
}

export function baseStat(role: Role, rarity: "R" | "SR" | "SSR", level: number, star: number) {
  const r = B.roleBase[role];
  const k = B.rarityMult[rarity] * (1 + B.perLevel * (level - 1)) * (1 + B.starMult * star);
  return { hp: r.hp * k, atk: r.atk * k, def: r.def * k, spd: r.spd };
}

export function gearMainValue(item: GearItem): number {
  return B.gearBase * (B.tierMult[item.tier] as number) * (1 + B.gearLevelBonus * item.level);
}

export function faction(a: Faction, b: Faction): number {
  if (BEATS[a] === b) return B.advantage;
  if (BEATS[b] === a) return B.disadvantage;
  return 1;
}

/** Permanent bonus from every dao fruit ever earned (held + spent): what makes a rebirth worth its reset. */
export function daoPower(state: GameState): number {
  return daoCurve(state.dao + state.prestige.daoSpent);
}

export function talentValue(state: GameState, stat: string): number {
  let v = 0;
  for (const t of TALENTS) if (t.stat === stat) v += (state.prestige.talents[t.id] ?? 0) * t.per;
  if (stat === "atk_pct" || stat === "hp_pct" || stat === "gold_pct") v += daoPower(state);
  return v;
}

export function mountBonus(state: GameState): number {
  let v = 0;
  for (const m of MOUNTS) {
    const s = state.mounts[m.id];
    if (s) v += B.mountBase + B.mountPerLevel * (s.level - 1);
  }
  return v;
}

export function petAura(state: GameState): { stat: StatKey; value: number } | null {
  if (!state.activePet) return null;
  const def = petById.get(state.activePet);
  const st = state.pets[state.activePet];
  if (!def || !st) return null;
  const extra = Math.floor(st.level / B.petStarEvery);
  return { stat: def.aura, value: def.base * (1 + B.petLevelGain * (st.level - 1)) * (1 + B.petStarGain * extra) };
}

/** combined 2/4-piece set bonuses for one hero (each set has its own 2pc identity + shared 4pc stat base & unique combat effect) */
export function setBonuses(items: GearItem[]): Bonus {
  const count: Record<string, number> = {};
  for (const it of items) count[it.set] = (count[it.set] ?? 0) + 1;
  const b: Bonus = {};
  for (const [setId, n] of Object.entries(count)) {
    const tr = GEAR_SET_TRAITS[setId];
    if (n >= 2) for (const [k, v] of Object.entries(tr ? tr.twoStat : B.setBonus2)) add(b, k as StatKey, v as number);
    if (n >= 4) for (const [k, v] of Object.entries(tr ? tr.fourStat : B.setBonus4)) add(b, k as StatKey, v as number);
  }
  return b;
}

export function heroGear(state: GameState, heroId: string): GearItem[] {
  const eq = state.equipped[heroId] ?? {};
  const out: GearItem[] = [];
  for (const slot of GEAR.slots) {
    const uid = eq[slot];
    if (uid == null) continue;
    const it = state.gear.find((g) => g.uid === uid);
    if (it) out.push(it);
  }
  return out;
}

/** 香火: multiplies attack and HP after every other bonus, so it keeps the same worth however geared the team is */
export const incenseMult = (state: GameState): number => Math.pow(B.incenseStep, state.prestige?.incense ?? 0);

export function heroStats(state: GameState, heroId: string): UnitStats {
  const def = heroById.get(heroId);
  const hs = state.heroes[heroId];
  if (!def || !hs) throw new Error(`unknown hero ${heroId}`);
  const base = baseStat(def.role, def.rarity, hs.level, hs.star);
  const b: Bonus = {};
  // passives: own (self + team) and every teammate's team-scope mods
  for (const memberId of state.team) {
    if (!memberId) continue;
    const m = heroById.get(memberId);
    const sk = m ? skillById.get(m.passive) : undefined;
    for (const mod of sk?.mods ?? []) {
      if (mod.scope === "team" || memberId === heroId) add(b, mod.stat, mod.value);
    }
  }
  // faction resonance and named pairs of the whole lineup
  const tf = teamFx(state.team) as Record<string, number>;
  for (const k of STAT_FX) if (tf[k]) add(b, k, tf[k] as number);
  const gear = heroGear(state, heroId);
  for (const it of gear) add(b, B.gearSlotMain[it.slot] as StatKey, gearMainValue(it));
  const sb = setBonuses(gear);
  for (const [k, v] of Object.entries(sb)) add(b, k as StatKey, v as number);
  const mb = mountBonus(state);
  add(b, "atk_pct", mb); add(b, "hp_pct", mb); add(b, "def_pct", mb);
  const pa = petAura(state);
  if (pa) add(b, pa.stat, pa.value);
  add(b, "atk_pct", talentValue(state, "atk_pct"));
  add(b, "hp_pct", talentValue(state, "hp_pct"));
  const cb = codexBonus(state);
  if (cb) { add(b, "atk_pct", cb); add(b, "hp_pct", cb); }
  const bl = blessingFor(state, heroId);
  if (bl) { add(b, "atk_pct", bl); add(b, "hp_pct", bl); }
  const inc = incenseMult(state);
  return {
    hp: Math.floor(base.hp * (1 + (b.hp_pct ?? 0)) * inc),
    atk: Math.floor(base.atk * (1 + (b.atk_pct ?? 0)) * inc),
    def: Math.floor(base.def * (1 + (b.def_pct ?? 0))),
    spd: Math.floor(base.spd * (1 + (b.spd_pct ?? 0))),
    crit: Math.min(1, B.baseCrit + (b.crit ?? 0)),
    critDmg: B.baseCritDmg + (b.crit_dmg ?? 0),
    dmgPct: b.dmg_pct ?? 0,
    healPct: b.heal_pct ?? 0,
    lifesteal: b.lifesteal ?? 0,
    reflect: b.reflect ?? 0,
  };
}

export function teamPower(state: GameState): number {
  let p = 0;
  for (const id of state.team) {
    if (!id) continue;
    const s = heroStats(state, id);
    p += s.hp / 10 + s.atk * 2 + s.def * 2;
  }
  return Math.floor(p);
}

export function enemyStats(arch: Arch, stage: number): UnitStats {
  const a = B.enemyArch[arch];
  const sc = B.stageScale(stage);
  return {
    hp: Math.floor(B.enemyBase.hp * a.hp * sc),
    atk: Math.floor(B.enemyBase.atk * a.atk * sc),
    def: Math.floor(B.enemyBase.def * a.def * sc),
    spd: Math.floor(B.enemyBase.spd * a.spd),
    crit: 0.05, critDmg: 1.5, dmgPct: 0, healPct: 0, lifesteal: 0, reflect: 0,
  };
}

/** damage reduction from defence: def / (def + K * attackerAtk), capped */
export function reduction(def: number, attackerAtk: number): number {
  if (def <= 0) return 0;
  return Math.min(B.defCap, def / (def + B.defK * Math.max(1, attackerAtk)));
}

export interface DamageIn {
  atk: number; coef: number; def: number; dmgPct: number;
  advMult: number; crit: boolean; critDmg: number; defMod?: number;
}
export function calcDamage(i: DamageIn): number {
  const def = Math.max(0, i.def * (1 + (i.defMod ?? 0)));
  const red = reduction(def, i.atk);
  let d = i.atk * i.coef * (1 - red) * i.advMult * (1 + i.dmgPct);
  if (i.crit) d *= i.critDmg;
  return Math.max(B.minDamage, Math.floor(d));
}

export const attackInterval = (spd: number) => 1.6 * (100 / Math.max(10, spd));

export function stageWaveCount(stage: number): number { return stage % 10 === 0 ? 3 : 3; }
export function goldPerKill(state: GameState, stage: number): number {
  return Math.floor(B.goldPerKill(stage) * (1 + talentValue(state, "gold_pct")));
}

/** what the player's own income talents (道果之力 included) multiply gold and dew by: side modes price their payouts with it so late-game rewards keep up with idle income */
export function incomeMult(state: GameState): { gold: number; dew: number } {
  return { gold: 1 + talentValue(state, "gold_pct"), dew: 1 + talentValue(state, "dew_pct") };
}

/** closed-form idle income per hour at a farmed stage (per-hour = kills/hour * reward) */
export function idleRatePerHour(state: GameState, stage: number) {
  const killsPerHour = B.killsPerSec * 3600;
  return {
    gold: Math.floor(killsPerHour * goldPerKill(state, stage)),
    dew: Math.floor(B.offlineDewPerHour(stage) * (1 + talentValue(state, "dew_pct"))),
    ticket: B.offlineTicketPerHour * (1 + talentValue(state, "ticket_pct")),
    gear: B.offlineGearPerHour,
  };
}
export function offlineCapHours(state: GameState): number {
  return B.offlineBaseHours + talentValue(state, "offline_hours") + perks(state).offline;
}

export { SKILLS, PETS, talentById, setById };
export type { Slot };

/** 道果 power: +1% per point up to 100, then it grows with the square root (14 000 道果 was +140x attack, which flattened every fight) */
export function daoCurve(total: number): number {
  const d = Math.max(0, total);
  const knee = 1 / B.daoPowerPer; // 100
  return d <= knee ? B.daoPowerPer * d : Math.sqrt(d / knee);
}
