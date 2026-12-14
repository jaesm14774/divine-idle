// 圖鑑與成就 — long-term collection and milestone goals derived directly from save state.
// Collection sets grant a small permanent team attack/HP bonus (+0.25% per claimed codex goal); bestiary and achievements grant resources.
// Because progress is derived from existing state fields (maxCleared, kills, gacha.total, heroes, ...), older saves automatically reflect history.
import { fmtNum } from "./fmt";
import { moveOf } from "./enemy-moves";
import { ENEMIES, HEROES } from "./data";
import { traitOf } from "./traits";
import type { GameState } from "./types";

/** codex = 神明圖鑑 (pays a permanent bonus), bestiary = 妖物圖鑑 (resources only), achieve = 成就 */
export type GoalGroup = "achieve" | "codex" | "bestiary";
export interface Reward { gold?: number; dew?: number; ticket?: number }
export interface Goal {
  id: string; group: GoalGroup; section: string; name: string; desc: string; need: number; reward: Reward;
  progress: (s: GameState) => number;
}

export const FACTION_NAME: Record<string, string> = { tian: "天界", fan: "梵境", xuan: "玄門", you: "幽冥", yao: "妖魔" };
/** every claimed 圖鑑 goal adds this much attack and HP to every god, for good (survives 輪迴) — 原創 */
export const CODEX_BONUS_PER = 0.0025;

const owned = (s: GameState) => Object.keys(s.heroes).filter((id) => HEROES.some((h) => h.id === id));
const ownedIn = (s: GameState, faction: string) => owned(s).filter((id) => HEROES.find((h) => h.id === id)?.faction === faction).length;
const sumVals = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + Math.max(0, b), 0);

const tiers = (id: string, section: string, name: (n: number) => string, desc: (n: number) => string, needs: number[], rewards: Reward[], progress: (s: GameState) => number): Goal[] =>
  needs.map((n, i) => ({ id: `${id}_${n}`, group: "achieve" as const, section, name: name(n), desc: desc(n), need: n, reward: rewards[i] as Reward, progress }));

const factionGoals = (): Goal[] => {
  const out: Goal[] = [];
  const factions = [...new Set(HEROES.map((h) => h.faction))];
  for (const f of factions) {
    const total = HEROES.filter((h) => h.faction === f).length;
    const needs = [...new Set([2, 3, total].filter((n) => n <= total))];
    needs.forEach((n, i) => out.push({
      id: `cx_${f}_${n}`, group: "codex", section: `${FACTION_NAME[f] ?? f}圖鑑`,
      name: n === total ? `${FACTION_NAME[f]}集齊` : `${FACTION_NAME[f]}同道 ${n} 位`,
      desc: `擁有 ${n} 位${FACTION_NAME[f]}神明`, need: n,
      reward: { dew: 12 + i * 10, ticket: n === total ? 2 : 0 },
      progress: (s) => ownedIn(s, f),
    }));
  }
  return out;
};

const ssrCount = (s: GameState) => owned(s).filter((id) => HEROES.find((h) => h.id === id)?.rarity === "SSR").length;

/** 妖物圖鑑: three kill tiers per monster (原創 numbers). Counts start from save v6, so old saves begin at 0. */
const bestiaryGoals = (): Goal[] => ENEMIES.flatMap((e) => {
  const boss = e.arch === "boss";
  const tiersOf = boss ? [10, 30, 80] : [60, 300, 1500];
  const rw: Reward[] = boss ? [{ dew: 12, ticket: 1 }, { dew: 25, ticket: 1 }, { dew: 50, ticket: 2 }] : [{ dew: 5 }, { dew: 12 }, { dew: 25 }];
  const tr = traitOf(e.id);
  const mv = moveOf(e.id);
  return tiersOf.map((n, i): Goal => ({
    id: `bx_${e.id}_${n}`, group: "bestiary", section: `${e.name}${boss ? "（Boss）" : ""}${tr ? `・${tr.name}` : ""}`,
    name: ["見習", "熟悉", "宗師"][i] + `：擊敗 ${n} 隻`, desc: i === 0 && tr ? `特性「${tr.name}」：${tr.counter}` : i === 1 && mv ? `招式「${mv.name}」：${mv.counter}` : `累計擊敗 ${e.name} ${n} 次`, need: n, reward: rw[i] as Reward,
    progress: (s) => s.bestiary[e.id] ?? 0,
  }));
});

export const GOALS: Goal[] = [
  ...factionGoals(),
  ...bestiaryGoals(),
  ...[
    { id: "cx_all_6", need: 6, name: "初具規模", desc: "擁有 6 位神明", reward: { dew: 20, ticket: 1 } },
    { id: "cx_all_10", need: 10, name: "群星璀璨", desc: "擁有 10 位神明", reward: { dew: 40, ticket: 2 } },
    { id: "cx_all_16", need: 16, name: "諸天齊聚", desc: "擁有 16 位神明", reward: { dew: 120, ticket: 5 } },
    { id: "cx_all_24", need: 24, name: "萬神殿堂", desc: "擁有 24 位跨界神明", reward: { dew: 200, ticket: 8 } },
    { id: "cx_all_36", need: 36, name: "諸天萬神之主", desc: "集齊全部 36 位諸神神魔", reward: { dew: 400, ticket: 15 } },
  ].map((g): Goal => ({ ...g, group: "codex", section: "總圖鑑", progress: (s) => owned(s).length })),
  ...[
    { id: "cx_ssr_3", need: 3, name: "三星高照", desc: "擁有 3 位 SSR", reward: { dew: 30, ticket: 1 } },
    { id: "cx_ssr_6", need: 6, name: "六合之主", desc: "擁有 6 位 SSR", reward: { dew: 80, ticket: 3 } },
    { id: "cx_ssr_12", need: 12, name: "十二主神", desc: "擁有 12 位 SSR 神明", reward: { dew: 180, ticket: 6 } },
    { id: "cx_ssr_20", need: 20, name: "神話大一統", desc: "擁有 20 位 SSR 神明", reward: { dew: 350, ticket: 12 } },
  ].map((g): Goal => ({ ...g, group: "codex", section: "總圖鑑", progress: ssrCount })),
  ...tiers("ach_stage", "推關", (n) => `登臨第 ${n} 關`, (n) => `歷史最高通關 ${n} 關`, [10, 30, 60, 100, 150, 200],
    [{ dew: 10 }, { dew: 20, ticket: 1 }, { dew: 30, ticket: 1 }, { dew: 50, ticket: 2 }, { dew: 80, ticket: 2 }, { dew: 120, ticket: 3 }], (s) => s.maxCleared),
  ...tiers("ach_kill", "斬妖", (n) => `斬妖 ${n}`, (n) => `累計擊敗 ${n} 名妖魔`, [100, 1000, 5000, 20000],
    [{ gold: 800 }, { dew: 15 }, { dew: 40, ticket: 1 }, { dew: 90, ticket: 3 }], (s) => s.stats.kills),
  ...tiers("ach_boss", "斬妖", (n) => `斬將 ${n}`, (n) => `累計擊敗 ${n} 名 Boss`, [5, 20, 50],
    [{ dew: 12 }, { dew: 30, ticket: 1 }, { dew: 70, ticket: 2 }], (s) => s.stats.bossKills),
  ...tiers("ach_pull", "祈願", (n) => `祈願 ${n} 次`, (n) => `累計祈願 ${n} 抽`, [30, 100, 300],
    [{ dew: 15, ticket: 1 }, { dew: 40, ticket: 2 }, { dew: 100, ticket: 4 }], (s) => s.gacha.total),
  ...tiers("ach_tower", "試煉", (n) => `登塔第 ${n} 層`, (n) => `試煉之塔最高 ${n} 層`, [10, 25, 50],
    [{ dew: 20 }, { dew: 50, ticket: 2 }, { dew: 110, ticket: 4 }], (s) => s.tower.best),
  ...tiers("ach_dungeon", "試煉", (n) => `副本通關 ${n} 層`, (n) => `各副本累計通關 ${n} 層`, [5, 20, 50],
    [{ dew: 15 }, { dew: 40, ticket: 1 }, { dew: 90, ticket: 3 }], (s) => sumVals(s.dungeon.cleared)),
  ...tiers("ach_arena", "試煉", (n) => `競技場 ${n} 勝`, (n) => `競技場累計勝利 ${n} 場`, [5, 20, 60],
    [{ dew: 15 }, { dew: 40, ticket: 1 }, { dew: 100, ticket: 3 }], (s) => s.arena.wins),
  ...tiers("ach_rebirth", "輪迴", (n) => `輪迴 ${n} 次`, (n) => `完成 ${n} 次輪迴`, [1, 3, 10],
    [{ dew: 30, ticket: 2 }, { dew: 70, ticket: 3 }, { dew: 160, ticket: 6 }], (s) => s.prestige.count),
  ...tiers("ach_beast", "收藏", (n) => `神獸 ${n} 隻`, (n) => `擁有 ${n} 隻神獸`, [2, 4, 6],
    [{ dew: 15 }, { dew: 35, ticket: 1 }, { dew: 80, ticket: 3 }], (s) => Object.keys(s.pets).length),
  ...tiers("ach_mount", "收藏", (n) => `坐騎 ${n} 匹`, (n) => `擁有 ${n} 匹坐騎`, [2, 4],
    [{ dew: 20 }, { dew: 60, ticket: 2 }], (s) => Object.keys(s.mounts).length),
];

export const goalById = new Map(GOALS.map((g) => [g.id, g]));
export const goalProgress = (s: GameState, g: Goal) => Math.max(0, Math.floor(g.progress(s)));
export const isClaimed = (s: GameState, id: string) => s.codex.claimed.includes(id);
export const isReady = (s: GameState, g: Goal) => !isClaimed(s, g.id) && goalProgress(s, g) >= g.need;
export const readyGoals = (s: GameState): Goal[] => GOALS.filter((g) => isReady(s, g));
export const hasReadyGoal = (s: GameState) => GOALS.some((g) => isReady(s, g));

/** permanent attack / HP bonus (fraction) from the claimed 圖鑑 goals */
export function codexBonus(s: GameState): number {
  let n = 0;
  for (const id of s.codex.claimed) if (goalById.get(id)?.group === "codex") n++;
  return n * CODEX_BONUS_PER;
}

export const rewardLine = (r: Reward): string[] => [
  ...(r.gold ? [`靈石 +${fmtNum(r.gold)}`] : []), ...(r.dew ? [`仙露 +${fmtNum(r.dew)}`] : []), ...(r.ticket ? [`天命符 +${r.ticket}`] : []),
];

export type GoalResult = { ok: true; lines: string[] } | { ok: false; msg: string };

export function claimGoal(s: GameState, id: string): GoalResult {
  const g = goalById.get(id);
  if (!g) return { ok: false, msg: "沒有這個目標" };
  if (isClaimed(s, id)) return { ok: false, msg: "已領取" };
  if (goalProgress(s, g) < g.need) return { ok: false, msg: "尚未達成" };
  s.codex.claimed.push(id);
  s.gold += g.reward.gold ?? 0; s.dew += g.reward.dew ?? 0; s.ticket += g.reward.ticket ?? 0;
  return { ok: true, lines: [`${g.name}：${rewardLine(g.reward).join("、")}${g.group === "codex" ? `（永久攻血 +${(CODEX_BONUS_PER * 100).toFixed(2)}%）` : ""}`] };
}

/** 一鍵領取: every finished goal at once (one save, one summary) */
export function claimAllGoals(s: GameState): GoalResult {
  const lines: string[] = []; let n = 0; const sum: Required<Reward> = { gold: 0, dew: 0, ticket: 0 }; let cx = 0;
  for (const g of readyGoals(s)) {
    const r = claimGoal(s, g.id);
    if (r.ok) { n++; sum.gold += g.reward.gold ?? 0; sum.dew += g.reward.dew ?? 0; sum.ticket += g.reward.ticket ?? 0; if (g.group === "codex") cx++; }
  }
  if (!n) return { ok: false, msg: "沒有可領的成就、神明圖鑑或妖物圖鑑獎勵" };
  lines.push(`領取 ${n} 項目標`, ...rewardLine(sum));
  if (cx) lines.push(`圖鑑加成 +${(cx * CODEX_BONUS_PER * 100).toFixed(2)}%（累計 ${(codexBonus(s) * 100).toFixed(2)}%）`);
  return { ok: true, lines };
}
