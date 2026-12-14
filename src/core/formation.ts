// 佈陣 (formation): maps each of the five team slots to a depth (0=front, 1=mid, 2=back) and lane (0..2).
// Formations provide team-wide bonuses, row/key-seat bonuses, cooldown reduction, and role-depth affinity.
// 自由陣 uses the default back-row tail rule with no stat bonuses.
import type { UnitStats } from "./formulas";
import type { Fx } from "./strategy";
import type { GameState, Role, StatKey } from "./types";

export interface FormPos { depth: 0 | 1 | 2; lane: number }
export type Mods = Partial<Record<StatKey, number>>;
export interface Formation {
  id: string; name: string; desc: string;
  /** best stage ever cleared that opens it (maxCleared survives rebirth) */
  unlock: number;
  /** five positions in team-slot order; null = free formation, depth is derived from the number of heroes */
  pos: FormPos[] | null;
  /** index of the 陣眼 (the key seat, gets `eye`) */
  eye: number;
  /** every hero / every hero in a row / the 陣眼 */
  all: Mods; row: Partial<Record<0 | 1 | 2, Mods>>; eyeMods: Mods;
  /** battle-side bonuses (cooldown reduction ...) merged into the team's resonance */
  team: Fx;
  /** the eye draws every melee monster while it stands (鋒矢陣) */
  draw?: boolean;
  /** one line for the card */
  tip: string;
}

const P = (depth: 0 | 1 | 2, lane: number): FormPos => ({ depth, lane });

export const FORMATIONS: Formation[] = [
  { id: "free", name: "自由陣", desc: "不設陣眼，沒有加成。隊伍排在前面的人站前排，最後 1～2 位站後排（和以前一樣）。", unlock: 0, pos: null, eye: -1, all: {}, row: {}, eyeMods: {}, team: {},
    tip: "無加成・依順序" },
  { id: "arrow", name: "鋒矢陣", desc: "一人在最前，兩人居中，兩人殿後，像一支箭。箭頭（陣眼）站著時，所有近戰妖物都衝著他打（法術妖物仍打後排），生命、防禦 +12%，放守護最穩；箭頭倒下後，兩翼就會被各路妖物打到。全隊攻擊 +5%。", unlock: 10,
    pos: [P(0, 1), P(1, 0), P(1, 2), P(2, 0.5), P(2, 1.5)], eye: 0, all: { atk_pct: 0.05 }, row: {}, eyeMods: { hp_pct: 0.12, def_pct: 0.12 }, team: {}, draw: true,
    tip: "突破：箭頭擋下所有近戰怪，放守護" },
  { id: "crane", name: "雁行陣", desc: "兩人在前護翼，三人在後齊射。前排生命 +6%；後排暴擊 +3%、暴傷 +8%。陣眼是左翼前排：攻防各 +5%。", unlock: 30,
    pos: [P(0, 0.5), P(0, 1.5), P(2, 0), P(2, 1), P(2, 2)], eye: 0, all: {}, row: { 0: { hp_pct: 0.06 }, 2: { crit: 0.03, crit_dmg: 0.08 } }, eyeMods: { atk_pct: 0.05, def_pct: 0.05 }, team: {},
    tip: "輸出：三個後排吃暴擊加成" },
  { id: "turtle", name: "玄武陣", desc: "三人築牆，兩人躲在牆後。全隊防禦 +5%、生命 +4%；後排治療 +8%；陣眼（中路前排）防禦 +8%、反彈 +3%。", unlock: 60,
    pos: [P(0, 1), P(0, 0), P(0, 2), P(2, 0.5), P(2, 1.5)], eye: 0, all: { def_pct: 0.05, hp_pct: 0.04 }, row: { 2: { heal_pct: 0.08 } }, eyeMods: { def_pct: 0.08, reflect: 0.03 }, team: {},
    tip: "耐久：撐過 Boss 的蓄力與狂暴" },
  { id: "bagua", name: "八卦陣", desc: "四人守住四角，一人居中。全隊攻防生命各 +2%、技能冷卻 −4%；陣眼（中央）攻擊與生命 +12%——敵方不易先打到他。", unlock: 100,
    pos: [P(1, 1), P(0, 0), P(0, 2), P(2, 0), P(2, 2)], eye: 0, all: { atk_pct: 0.02, def_pct: 0.02, hp_pct: 0.02 }, row: {}, eyeMods: { atk_pct: 0.12, hp_pct: 0.12 }, team: { cdr: 0.04 },
    tip: "均衡：中央是最強輸出位" },
];
export const formationById = new Map(FORMATIONS.map((f) => [f.id, f]));
export const DEFAULT_FORMATION = "free";
export const formationOf = (id: string | undefined): Formation => formationById.get(id ?? "") ?? (FORMATIONS[0] as Formation);
export const isUnlocked = (s: Pick<GameState, "maxCleared">, f: Formation): boolean => s.maxCleared >= f.unlock;

/** a hero standing well for its role (non-free formations only) */
export function roleFit(role: Role, depth: number): { mods: Mods; label: string } | null {
  if (role === "guard" && depth === 0) return { mods: { hp_pct: 0.05, def_pct: 0.05 }, label: "守護頂在前排：生命、防禦 +5%" };
  if (role === "striker" && depth <= 1) return { mods: { atk_pct: 0.04 }, label: "斬伐站在前中排：攻擊 +4%" };
  if (role === "controller" && depth >= 1) return { mods: { spd_pct: 0.04 }, label: "封鎮在中後排：速度 +4%" };
  if (role === "support" && depth === 2) return { mods: { heal_pct: 0.06 }, label: "輔佑藏在後排：治療 +6%" };
  return null;
}

const addMods = (a: Mods, b: Mods | undefined): Mods => { const r = { ...a }; if (b) for (const [k, v] of Object.entries(b)) r[k as StatKey] = (r[k as StatKey] ?? 0) + (v as number); return r; };

/** the total modifiers seat `idx` gives its hero */
export function seatMods(f: Formation, idx: number, role: Role): { mods: Mods; notes: string[] } {
  if (!f.pos) return { mods: {}, notes: [] };
  const depth = (f.pos[idx] as FormPos).depth;
  let mods = addMods({}, f.all);
  const notes: string[] = [];
  if (Object.keys(f.all).length) notes.push("陣法全隊加成");
  const row = f.row[depth];
  if (row) { mods = addMods(mods, row); notes.push(`${["前排", "中排", "後排"][depth]}加成`); }
  if (idx === f.eye) { mods = addMods(mods, f.eyeMods); notes.push("陣眼加成"); }
  const fit = roleFit(role, depth);
  if (fit) { mods = addMods(mods, fit.mods); notes.push(fit.label); }
  return { mods, notes };
}

/** 站位 (lanes.ts): for each filled seat, the nearest filled seat in front of it in its lane (it shields this one from melee)
 * and the nearest one behind it (a brute's swing at this seat carries through to it). Mirrors Battle.covered / behind. */
export function seatLanes(f: Formation, filled: boolean[], reach = 0.6): { front?: number; behind?: number }[] {
  const pos = f.pos;
  if (!pos) return filled.map(() => ({}));
  return pos.map((p, i) => {
    const r: { front?: number; behind?: number } = {};
    if (!filled[i]) return r;
    pos.forEach((o, j) => {
      if (j === i || !filled[j] || Math.abs(o.lane - p.lane) > reach) return;
      if (o.depth < p.depth && (r.front == null || o.depth > (pos[r.front] as FormPos).depth)) r.front = j;
      if (o.depth > p.depth && (r.behind == null || o.depth < (pos[r.behind] as FormPos).depth)) r.behind = j;
    });
    return r;
  });
}

/** apply percentage modifiers to a hero's battle stats (a copy is returned) */
export function applyMods(st: UnitStats, m: Mods): UnitStats {
  const r = { ...st };
  r.atk = Math.floor(r.atk * (1 + (m.atk_pct ?? 0)));
  r.def = Math.floor(r.def * (1 + (m.def_pct ?? 0)));
  r.hp = Math.floor(r.hp * (1 + (m.hp_pct ?? 0)));
  r.spd = r.spd * (1 + (m.spd_pct ?? 0));
  r.crit = Math.min(1, r.crit + (m.crit ?? 0)); r.critDmg += m.crit_dmg ?? 0; r.dmgPct += m.dmg_pct ?? 0;
  r.healPct += m.heal_pct ?? 0; r.lifesteal += m.lifesteal ?? 0; r.reflect += m.reflect ?? 0;
  return r;
}

const NAME: Record<string, string> = { atk_pct: "攻擊", def_pct: "防禦", hp_pct: "生命", spd_pct: "速度", crit: "暴擊", crit_dmg: "暴傷", dmg_pct: "增傷", heal_pct: "治療", lifesteal: "吸血", reflect: "反彈" };
export const describeMods = (m: Mods): string => Object.entries(m).filter(([, v]) => v).map(([k, v]) => `${NAME[k] ?? k} +${Math.round((v as number) * 100)}%`).join("、");

/** best seating for the heroes of `team` in formation `f`: sturdy roles forward, casters and healers behind, strikers on the 陣眼 */
export function arrange(team: (string | null)[], f: Formation, roleOf: (id: string) => Role | undefined): (string | null)[] {
  const heroes = team.filter((x): x is string => !!x);
  if (!f.pos) return [...heroes, ...Array(5 - heroes.length).fill(null)];
  const order: Record<string, number> = { guard: 0, striker: 1, controller: 2, support: 3 };
  const seats = f.pos.map((p, i) => ({ i, depth: p.depth, eye: i === f.eye })).sort((a, b) => a.depth - b.depth || Number(b.eye) - Number(a.eye) || a.i - b.i);
  const pool = [...heroes].sort((a, b) => (order[roleOf(a) ?? "striker"] ?? 1) - (order[roleOf(b) ?? "striker"] ?? 1));
  const out: (string | null)[] = [null, null, null, null, null];
  // a front-row guard may be needed, but the eye of an offensive formation goes to a striker when there is one
  const eyeSeat = seats.find((x) => x.eye);
  const striker = pool.find((id) => roleOf(id) === "striker");
  if (eyeSeat && striker && (f.eyeMods.atk_pct ?? 0) > 0 && pool.length >= 2) { out[eyeSeat.i] = striker; pool.splice(pool.indexOf(striker), 1); }
  for (const seat of seats) if (out[seat.i] === null && pool.length) out[seat.i] = pool.shift() as string;
  return out;
}

export const teamFxOfFormation = (f: Formation): Fx => f.team;
