// Strategy layer: faction resonance, named hero pairs and stage affixes.
// Everything here is derived from the team / the stage number, so nothing is saved and old saves stay valid.
import synergyJson from "../data/synergy.json";
import { heroById } from "./data";
import type { Faction, StatKey } from "./types";

/** stat parts flow through heroStats; the rest are read by the battle itself */
export interface Fx {
  atk_pct?: number; def_pct?: number; hp_pct?: number; spd_pct?: number; crit?: number; crit_dmg?: number;
  dmg_pct?: number; heal_pct?: number; lifesteal?: number; reflect?: number;
  /** active-skill cooldown reduction (0.1 = 10% shorter) */
  cdr?: number;
  /** extra damage of every burn (0.4 = +40%) */
  dotMult?: number;
  shieldMult?: number; healMult?: number;
  /** seconds added to every stun an ally lands */
  stunPlus?: number;
}
export const STAT_FX: StatKey[] = ["atk_pct", "def_pct", "hp_pct", "spd_pct", "crit", "crit_dmg", "dmg_pct", "heal_pct", "lifesteal", "reflect"];

interface Tier { n: number; desc: string; fx: Fx }
interface Data {
  factions: Record<string, { name: string; tiers: Tier[] }>;
  mix: { name: string; desc: string; fx: Fx };
  pairs: { id: string; name: string; heroes: [string, string]; desc: string; fx: Fx }[];
  affixes: { id: string; name: string; desc: string; hint: string; fx: AffixFx }[];
}
const D = synergyJson as unknown as Data;

export interface AffixFx { dotMult?: number; enemyShield?: number; spd?: number; allyHeal?: number; enemyAtk?: number; enemyTaken?: number }
export interface Affix { id: string; name: string; desc: string; hint: string; fx: AffixFx }

export interface Synergy {
  id: string; name: string; kind: "faction" | "pair" | "mix";
  /** what the player must do to switch it on, in plain words */
  need: string; desc: string; active: boolean; fx: Fx;
}

const FACTION_LABEL: Record<string, string> = { tian: "天", fan: "梵", xuan: "玄", you: "幽", yao: "妖" };

export function factionCounts(team: (string | null)[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const id of team) { const h = id ? heroById.get(id) : undefined; if (h) c[h.faction] = (c[h.faction] ?? 0) + 1; }
  return c;
}

/** every resonance and pair, each with an active flag (the UI shows inactive ones as goals) */
export function synergies(team: (string | null)[]): Synergy[] {
  const out: Synergy[] = [];
  const cnt = factionCounts(team);
  const ids = new Set(team.filter((x): x is string => !!x));
  for (const f of Object.keys(D.factions)) {
    const fd = D.factions[f] as { name: string; tiers: Tier[] };
    const have = cnt[f] ?? 0;
    const cur = [...fd.tiers].reverse().find((t) => have >= t.n);
    const next = fd.tiers.find((t) => have < t.n);
    const t = cur ?? (next as Tier);
    out.push({
      id: `f_${f}`, name: `${fd.name}${cur ? `（${cur.n} 人）` : ""}`, kind: "faction",
      need: cur ? `${FACTION_LABEL[f]}陣營 ${have} 人${next ? `，再 ${next.n - have} 人升級` : "，已達最高"}` : `${FACTION_LABEL[f]}陣營 ${have}/${fd.tiers[0]?.n} 人`,
      desc: t.desc, active: !!cur, fx: cur ? cur.fx : {},
    });
  }
  const four = ["tian", "fan", "xuan", "you"].every((f) => (cnt[f] ?? 0) >= 1);
  out.push({ id: "mix", name: D.mix.name, kind: "mix", need: `四個陣營各 1 人（現有 ${Object.keys(cnt).length}/4）`, desc: D.mix.desc, active: four, fx: four ? D.mix.fx : {} });
  for (const p of D.pairs) {
    const on = p.heroes.every((h) => ids.has(h));
    out.push({ id: p.id, name: p.name, kind: "pair", need: p.heroes.map((h) => heroById.get(h)?.name ?? h).join(" ＋ "), desc: p.desc, active: on, fx: on ? p.fx : {} });
  }
  return out;
}

export function teamFx(team: (string | null)[]): Fx {
  const total: Record<string, number> = {};
  for (const s of synergies(team)) if (s.active) for (const [k, v] of Object.entries(s.fx)) total[k] = (total[k] ?? 0) + (v as number);
  return total as Fx;
}

/** the stage affix: a fixed rotation by stage number (none for the first few stages and every 6th) */
export function affixOf(stage: number): Affix | null {
  if (stage < 5) return null;
  const i = stage % 6; // 0 = a quiet stage
  return i === 0 ? null : (D.affixes[i - 1] as Affix);
}

export const AFFIXES = D.affixes as Affix[];
export type { Faction };
