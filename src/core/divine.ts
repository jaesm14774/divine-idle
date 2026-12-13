// 神通 (team ultimate): a player-timed team skill layered on top of auto-battle.
// The gauge fills from dealing damage, taking damage, and scoring kills; timing the release ring scales the effect.
import type { Effect, Faction } from "./types";

export interface UltDef { faction: Faction; name: string; desc: string; effects: Effect[] }

export const ULT = {
  max: 100,
  /** gauge from an own non-burn hit (crit x1.5) */
  perHit: 1.6,
  /** gauge per 1% of max HP an own unit loses (getting hurt also charges it) */
  perHurtPct: 0.5,
  perKill: 5,
  /** seconds a full gauge waits for the player before it fires by itself (auto quality). Was 2.5: late waves die in 3-4 s,
   *  so an untapped 神通 came too late and an idle team lost stages every sim called easy (0/10 vs 10/10, playtest round 4).
   *  The tap ring freezes the battle, so tapping needs no battle time; this only sets how long the button invites a tap. */
  autoDelay: 1.0,
  /** overall strength of every ult effect */
  power: 1,
  /** timing ring results (the UI decides which one the player hit) */
  quality: { miss: 0.85, auto: 1, good: 1.2, perfect: 1.5 },
} as const;
export type UltQuality = keyof typeof ULT.quality;

/** one ult per faction; a team uses the ult of the faction most of its members share (ties: the earliest seat) */
export const ULTS: Record<Faction, UltDef> = {
  tian: {
    faction: "tian", name: "九霄雷罰", desc: "雷霆轟擊全體敵人（2.4 倍）並眩暈 1 秒，可打斷蓄力。",
    effects: [{ type: "damage", target: "enemy_all", coef: 2.4 }, { type: "stun", target: "enemy_all", dur: 1 }],
  },
  fan: {
    faction: "fan", name: "萬佛金身", desc: "全隊回血（缺血越多回越多）、加護盾 6 秒並淨化負面狀態。",
    effects: [{ type: "cleanse", target: "ally_all" }, { type: "heal", target: "ally_all", coef: 2.2, scaleMissing: 1 }, { type: "shield", target: "ally_all", coef: 0.18, dur: 6 }],
  },
  xuan: {
    faction: "xuan", name: "太極歸元", desc: "劍氣掃過全體（1.6 倍），全隊技能冷卻 −4 秒、攻速 +30% 持續 6 秒。",
    effects: [{ type: "damage", target: "enemy_all", coef: 1.6 }, { type: "cdcut", target: "ally_all", value: 4 }, { type: "buff", target: "ally_all", stat: "spd_pct", value: 0.3, dur: 6 }],
  },
  you: {
    faction: "you", name: "黃泉引渡", desc: "全體灼燒 5 秒，再補一擊（1.4 倍，血量低於 35% 的敵人受 2 倍）。",
    effects: [{ type: "dot", target: "enemy_all", coef: 0.9, dur: 5 }, { type: "damage", target: "enemy_all", coef: 1.4, execute: { below: 0.35, mult: 2 } }],
  },
  yao: {
    faction: "yao", name: "百妖夜行", desc: "妖氣衝擊全體（2 倍）。",
    effects: [{ type: "damage", target: "enemy_all", coef: 2 }],
  },
};

/** the ult a line-up uses: the most common faction, ties broken by seat order */
export function ultOf(factions: Faction[]): UltDef {
  const n = new Map<Faction, number>();
  for (const f of factions) n.set(f, (n.get(f) ?? 0) + 1);
  let best: Faction | null = null; let bn = 0;
  for (const f of factions) { const c = n.get(f) ?? 0; if (c > bn) { best = f; bn = c; } }
  return ULTS[best ?? "tian"];
}
