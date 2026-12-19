// 諸天盛典 (Live-Ops Rotating Festival & Newcomer Event Hub) — pure core, zero DOM, deterministic clock & Rng.
// Features:
//   1) 封神之路 (Newcomer 10-Milestone Festival + Pick-1-of-4 Archetype SSR Selector Box!)
//   2) 輪替盛典主題 (4 weekly rotating festival themes giving +50% bonus tokens on the featured activity)
//   3) 天宮寶庫 (4x4 interactive multi-floor treasure flip board with 靈氣翻倍 & 金鑰傳送門 risk/reward)
//   4) 天命星宿 (4x4 tactical bingo board with 16 fun objectives, 10 line bonuses & full-clear grand prize)
//   5) 盛典兌換坊 (event token shop with high-value tickets, dew, gear chests, vault keys & hero shards)
import { B } from "../balance";
import { HEROES, heroById } from "../data";
import { fmtNum } from "../fmt";
import { incomeMult } from "../formulas";
import { addGear, convertOverflow, dayKey, rollGear } from "../game";
import { Rng } from "../rng";
import type { EventsState, GameState } from "../types";
import { PUZZLES } from "./puzzle";
import { mfail, mok, type MResult } from "./common";

export const FESTIVAL_THEMES = [
  { id: "f_vault", name: "天宮開庫盛典", focus: "vault", desc: "本週主題：天宮寶庫翻牌獲得的盛典靈幣 +50%，每日免費多送 1 把靈鑰！" },
  { id: "f_horde", name: "鎮壓魔潮盛典", focus: "horde", desc: "本週主題：魔潮無盡結算獲得的盛典靈幣 +50%，斬妖除魔趁現在！" },
  { id: "f_puzzle", name: "諸神演武盛典", focus: "puzzle", desc: "本週主題：神算殘局與競技切磋焦點週，完成星宿連線額外加碼靈幣！" },
  { id: "f_star", name: "萬象占星盛典", focus: "bingo", desc: "本週主題：點亮天命星宿格獲得的盛典靈幣 +50%，連線集福最划算！" },
] as const;

export const festivalCycle = (now: number) => Math.floor((dayKey(now) + 3) / 7);
export const currentFestival = (now: number) => {
  const c = festivalCycle(now);
  return FESTIVAL_THEMES[((c % FESTIVAL_THEMES.length) + FESTIVAL_THEMES.length) % FESTIVAL_THEMES.length]!;
};
export const festivalEndsIn = (now: number) => (festivalCycle(now) + 1) * 7 * 86_400_000 - 3 * 86_400_000 - now;

// ---------------------------------------------------------------- 新手盛典：封神之路
export interface NewcomerGoal {
  id: string;
  name: string;
  desc: string;
  need: number;
  progress: (s: GameState) => number;
  reward: { gold?: number; dew?: number; ticket?: number; jade?: number; keys?: number; tokens?: number };
}

export const NEWCOMER_GOALS: NewcomerGoal[] = [
  { id: "nc_s1", name: "初入諸天", desc: "通關主線第 1 關", need: 1, progress: (s) => s.maxCleared, reward: { gold: 600, ticket: 2 } },
  { id: "nc_pull", name: "首次祈願", desc: "累計祈願 10 次", need: 10, progress: (s) => s.gacha.total, reward: { dew: 30, keys: 3 } },
  { id: "nc_stance", name: "心法悟道", desc: "替任意神明切換 1 次心法流派", need: 1, progress: (s) => s.events?.stats.stanceSwaps ?? 0, reward: { jade: 30, gold: 1500, keys: 2 } },
  { id: "nc_s5", name: "靈山斬妖", desc: "通關主線第 5 關", need: 5, progress: (s) => s.maxCleared, reward: { ticket: 3, keys: 3 } },
  { id: "nc_s10", name: "初戰煞王", desc: "擊敗第 10 關黑山煞王", need: 10, progress: (s) => s.maxCleared, reward: { jade: 60, dew: 80, keys: 4 } },
  { id: "nc_puzzle", name: "神算初試", desc: "破解 1 關「神算殘局」", need: 1, progress: (s) => s.puzzles?.cleared.length ?? 0, reward: { ticket: 2, tokens: 80 } },
  { id: "nc_s15", name: "秘境開門", desc: "通關主線第 15 關", need: 15, progress: (s) => s.maxCleared, reward: { ticket: 3, keys: 4 } },
  { id: "nc_horde", name: "魔潮首戰", desc: "魔潮無盡累計突破 3 波", need: 3, progress: (s) => Math.max(s.horde?.bestWaves ?? 0, s.events?.stats.hordeWaves ?? 0), reward: { jade: 60, tokens: 100 } },
  { id: "nc_gods", name: "仙班初成", desc: "收集 8 位不同神明", need: 8, progress: (s) => Object.keys(s.heroes).length, reward: { ticket: 3, dew: 120 } },
  { id: "nc_s30", name: "踏入幽冥", desc: "通關主線第 30 關", need: 30, progress: (s) => s.maxCleared, reward: { jade: 100, keys: 5, tokens: 120 } },
];

export const NEWCOMER_SSR_NEED = 5;
export const NEWCOMER_SSR_CHOICES = [
  { id: "h_wukong", tag: "連斬暴擊核心", pitch: "大聖破陣清場、鬥戰勝佛斬王，推關泛用第一把交椅" },
  { id: "h_fenyu", tag: "灼燒引爆核心", pitch: "全場業火灼燒＋奧義引爆，專剋荊棘與高防敵群" },
  { id: "h_guanyin", tag: "金身護佑核心", pitch: "全隊淨化＋回血＋不死庇護＋極樂淨土神域，最穩保命" },
  { id: "h_fulu", tag: "雷霆斷招核心", pitch: "全體定身＋破甲＋沉默斷招，控場與破綻增傷雙核心" },
] as const;

// ---------------------------------------------------------------- 天宮寶庫 (4x4 Flip Board)
export type VaultPrizeKind = "portal" | "double" | "ticket" | "jade" | "dew" | "gold" | "tokens" | "gear";
export interface VaultCell { idx: number; kind: VaultPrizeKind; label: string }

const VAULT_TEMPLATE: VaultPrizeKind[] = [
  "portal", "double", "double", "ticket", "ticket", "jade", "jade", "gear",
  "tokens", "tokens", "tokens", "dew", "dew", "gold", "gold", "gold",
];

export function vaultLayout(floor: number, seed: number): VaultCell[] {
  const r = new Rng((seed ^ Math.imul(floor, 2654435761)) >>> 0);
  const pool = [...VAULT_TEMPLATE];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const names: Record<VaultPrizeKind, string> = {
    portal: "金鑰傳送門", double: "靈氣翻倍", ticket: "天命符", jade: "仙玉",
    dew: "仙露", gold: "靈石", tokens: "盛典靈幣", gear: "隨機法器",
  };
  return pool.map((kind, idx) => ({ idx, kind, label: names[kind] }));
}

// ---------------------------------------------------------------- 天命星宿 (4x4 Bingo)
export interface BingoCell {
  idx: number;
  name: string;
  desc: string;
  need: number;
  /** every metric here is a lifetime total, so from the second week on a cell counts only what was done since the week began */
  progress: (s: GameState) => number;
  tokens: number;
  /** need in repeat weeks (the first week uses `need` against lifetime totals); defaults to `need` */
  weekly?: number;
  /** description in repeat weeks when `weekly` differs from `need` */
  weeklyDesc?: string;
  /** lifetime ceiling of the metric: a week that starts at the ceiling can no longer improve it, so the cell counts as met */
  ceiling?: () => number;
}

export const BINGO_CELLS: BingoCell[] = [
  { idx: 0, name: "斬妖百隻", desc: "累計擊殺 40 隻妖魔", need: 40, progress: (s) => s.stats.kills, tokens: 30 },
  { idx: 1, name: "神明祈願", desc: "累計祈願 10 次", need: 10, progress: (s) => s.gacha.total, tokens: 35 },
  { idx: 2, name: "悟道心法", desc: "切換任意神明心法 1 次", need: 1, progress: (s) => s.events?.stats.stanceSwaps ?? 0, tokens: 35 },
  { idx: 3, name: "推關先鋒", desc: "最高通關達第 10 關", need: 10, weekly: 3, weeklyDesc: "本週新增通關 3 關", progress: (s) => s.maxCleared, tokens: 40 },
  { idx: 4, name: "試煉登塔", desc: "試煉之塔通關第 3 層", need: 3, weekly: 1, weeklyDesc: "本週試煉之塔再登 1 層", progress: (s) => s.tower.best, tokens: 35 },
  { idx: 5, name: "神通顯威", desc: "戰鬥中施放神通 3 次", need: 3, progress: (s) => s.events?.stats.ultsCast ?? 0, tokens: 40 },
  { idx: 6, name: "當頭斷招", desc: "成功打斷敵方蓄力 2 次", need: 2, progress: (s) => s.events?.stats.interrupts ?? 0, tokens: 45 },
  { idx: 7, name: "殘局破陣", desc: "破解 1 關神算殘局", need: 1, ceiling: () => PUZZLES.length, weeklyDesc: "本週新破 1 關神算殘局（全數破解後自動點亮）", progress: (s) => s.puzzles?.cleared.length ?? 0, tokens: 45 },
  { idx: 8, name: "仙班濟濟", desc: "擁有 6 位不同神明", need: 6, weekly: 1, ceiling: () => HEROES.length, weeklyDesc: "本週新增 1 位神明（集滿全部後自動點亮）", progress: (s) => Object.keys(s.heroes).length, tokens: 35 },
  { idx: 9, name: "寶庫探秘", desc: "天宮寶庫翻開 5 格", need: 5, progress: (s) => (s.events ? (s.events.vaultFloor - 1) * 8 + s.events.vaultOpened.length : 0), tokens: 40 },
  { idx: 10, name: "魔潮抗敵", desc: "魔潮無盡突破 3 波", need: 3, progress: (s) => s.events?.stats.hordeWaves ?? 0, tokens: 50 },
  { idx: 11, name: "法器齊備", desc: "收集 8 件法器", need: 8, weeklyDesc: "本週新收集 8 件法器", progress: (s) => s.gear.length, tokens: 35 },
  { idx: 12, name: "競技交鋒", desc: "競技場參戰 1 場", need: 1, progress: (s) => s.arena.wins + s.arena.losses, tokens: 35 },
  { idx: 13, name: "秘境闖關", desc: "秘境探索通過 3 個節點", need: 3, weekly: 1, weeklyDesc: "本週秘境再推進 1 個節點", progress: (s) => s.rift.best, tokens: 45 },
  { idx: 14, name: "斬將除魔", desc: "累計擊殺 3 位魔王", need: 3, progress: (s) => s.stats.bossKills, tokens: 40 },
  { idx: 15, name: "奇遇隨緣", desc: "完成 2 次奇遇抉擇", need: 2, progress: (s) => s.adventure.made, tokens: 35 },
];

export const BINGO_LINES: number[][] = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // 4 rows
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // 4 cols
  [0, 5, 10, 15], [3, 6, 9, 12], // 2 diagonals
];

/** the first festival week counts lifetime totals (a newcomer board); from the next week on `bingoBase` holds the totals at that
 *  week's start, so a lit cell must be earned again instead of being re-claimable the moment the board resets */
export function bingoProgress(s: GameState, c: BingoCell): number {
  const raw = Math.max(0, Math.floor(c.progress(s)));
  const base = s.events?.bingoBase;
  if (!base) return raw;
  const b = base[c.idx] ?? 0;
  if (c.ceiling && b >= c.ceiling()) return bingoNeed(s, c);
  return Math.max(0, raw - b);
}
export const bingoNeed = (s: GameState, c: BingoCell): number => (s.events?.bingoBase ? c.weekly ?? c.need : c.need);
export const bingoDesc = (s: GameState, c: BingoCell): string => (s.events?.bingoBase ? c.weeklyDesc ?? `本週新增：${c.desc}` : c.desc);

// ---------------------------------------------------------------- 盛典兌換坊
export interface EventShopItem {
  id: string;
  name: string;
  desc: string;
  cost: number;
  limit: number;
  kind: "ticket" | "key" | "dew" | "gear" | "ssr_shard";
  amount: number;
}

export const EVENT_SHOP: EventShopItem[] = [
  { id: "es_ticket", name: "天命符 ×1", desc: "祈願召請神明", cost: 45, limit: 10, kind: "ticket", amount: 1 },
  { id: "es_key", name: "寶庫靈鑰 ×2", desc: "用於天宮寶庫翻牌尋寶", cost: 35, limit: 8, kind: "key", amount: 2 },
  { id: "es_dew", name: "仙露禮匣", desc: "依進度獲得 35 分鐘放置仙露（保底 60）", cost: 40, limit: 8, kind: "dew", amount: 35 },
  { id: "es_gear", name: "玄品法器箱", desc: "立刻開出 1 件高階法器", cost: 55, limit: 5, kind: "gear", amount: 1 },
  { id: "es_shard", name: "隨機 SSR 魂魄 ×10", desc: "隨機為 1 位已擁有 SSR 補 10 片碎片（未有 SSR 則換仙玉 +80）", cost: 120, limit: 4, kind: "ssr_shard", amount: 10 },
];

// ---------------------------------------------------------------- State & Normalize
export function defaultEvents(now: number, seed = 2026): EventsState {
  return {
    newcomerClaimed: [],
    newcomerSsrClaimed: false,
    stats: { stanceSwaps: 0, ultsCast: 0, interrupts: 0, puzzlesCleared: 0, hordeWaves: 0 },
    cycle: festivalCycle(now),
    tokens: 0,
    keys: 3, // welcome gift: 3 keys so the player can immediately flip 3 tiles!
    keyDay: dayKey(now),
    vaultFloor: 1,
    vaultSeed: Math.max(1, (seed ^ 0x5f3759df) >>> 0),
    vaultOpened: [],
    vaultDouble: false,
    vaultFoundPortal: false,
    bingoClaimed: [],
    bingoLines: [],
    bingoGrand: false,
    shopBought: {},
  };
}

export function normalizeEvents(raw: unknown, now: number, seed: number): EventsState {
  const base = defaultEvents(now, seed);
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n))) : d;
  };
  const goalSet = new Set(NEWCOMER_GOALS.map((g) => g.id));
  const st = (r.stats && typeof r.stats === "object" ? r.stats : {}) as Record<string, unknown>;
  const shopBought: Record<string, number> = {};
  if (r.shopBought && typeof r.shopBought === "object") {
    for (const it of EVENT_SHOP) {
      const v = int((r.shopBought as Record<string, unknown>)[it.id], 0, it.limit, 0);
      if (v > 0) shopBought[it.id] = v;
    }
  }
  const today = dayKey(now);
  return {
    newcomerClaimed: Array.isArray(r.newcomerClaimed)
      ? [...new Set(r.newcomerClaimed.filter((x): x is string => typeof x === "string" && goalSet.has(x)))]
      : [],
    newcomerSsrClaimed: r.newcomerSsrClaimed === true,
    stats: {
      stanceSwaps: int(st.stanceSwaps, 0, 1e6, 0),
      ultsCast: int(st.ultsCast, 0, 1e6, 0),
      interrupts: int(st.interrupts, 0, 1e6, 0),
      puzzlesCleared: int(st.puzzlesCleared, 0, 1e6, 0),
      hordeWaves: int(st.hordeWaves, 0, 1e6, 0),
    },
    cycle: int(r.cycle, 0, festivalCycle(now), festivalCycle(now)),
    tokens: int(r.tokens, 0, 1e9, 0),
    keys: int(r.keys, 0, 1e6, 3),
    keyDay: int(r.keyDay, 0, today, today),
    vaultFloor: int(r.vaultFloor, 1, 1e5, 1),
    vaultSeed: int(r.vaultSeed, 1, 2 ** 31 - 1, base.vaultSeed),
    vaultOpened: Array.isArray(r.vaultOpened)
      ? [...new Set(r.vaultOpened.map((x) => int(x, -1, 15, -1)).filter((x) => x >= 0 && x < 16))]
      : [],
    vaultDouble: r.vaultDouble === true,
    vaultFoundPortal: r.vaultFoundPortal === true,
    bingoClaimed: Array.isArray(r.bingoClaimed)
      ? [...new Set(r.bingoClaimed.map((x) => int(x, -1, 15, -1)).filter((x) => x >= 0 && x < 16))]
      : [],
    bingoLines: Array.isArray(r.bingoLines)
      ? [...new Set(r.bingoLines.map((x) => int(x, -1, BINGO_LINES.length - 1, -1)).filter((x) => x >= 0))]
      : [],
    bingoGrand: r.bingoGrand === true,
    bingoBase: Array.isArray(r.bingoBase) && r.bingoBase.length === BINGO_CELLS.length
      ? r.bingoBase.map((x) => int(x, 0, 1e12, 0))
      : undefined,
    shopBought,
  };
}

export function ensureEvents(s: GameState, now: number): EventsState {
  if (!s.events) s.events = defaultEvents(now, s.rngState || 2026);
  const ev = s.events;
  const today = dayKey(now);
  if (today > ev.keyDay) {
    ev.keyDay = today;
    ev.keys += currentFestival(now).focus === "vault" ? 4 : 3;
  }
  const cyc = festivalCycle(now);
  if (cyc > ev.cycle) {
    ev.cycle = cyc;
    ev.shopBought = {};
    ev.bingoClaimed = [];
    ev.bingoLines = [];
    ev.bingoGrand = false;
    ev.bingoBase = BINGO_CELLS.map((c) => Math.max(0, Math.floor(c.progress(s))));
  }
  return ev;
}

// ---------------------------------------------------------------- Actions
export function claimNewcomerGoal(s: GameState, now: number, goalId: string): MResult<string[]> {
  const ev = ensureEvents(s, now);
  const g = NEWCOMER_GOALS.find((x) => x.id === goalId);
  if (!g) return mfail("找不到此里程碑");
  if (ev.newcomerClaimed.includes(goalId)) return mfail("已領取過");
  if (g.progress(s) < g.need) return mfail("尚未達成條件");
  ev.newcomerClaimed.push(goalId);
  const rw = g.reward;
  const lines: string[] = [];
  if (rw.gold) { s.gold += rw.gold; lines.push(`靈石 +${fmtNum(rw.gold)}`); }
  if (rw.dew) { s.dew += rw.dew; lines.push(`仙露 +${fmtNum(rw.dew)}`); }
  if (rw.ticket) { s.ticket += rw.ticket; lines.push(`天命符 +${rw.ticket}`); }
  if (rw.jade) { s.premium.jade += rw.jade; lines.push(`仙玉 +${rw.jade}`); }
  if (rw.keys) { ev.keys += rw.keys; lines.push(`寶庫靈鑰 +${rw.keys}`); }
  if (rw.tokens) { ev.tokens += rw.tokens; lines.push(`盛典靈幣 +${rw.tokens}`); }
  return mok([`完成「${g.name}」`, ...lines]);
}

export function canClaimNewcomerSsr(s: GameState, now: number): boolean {
  const ev = ensureEvents(s, now);
  return !ev.newcomerSsrClaimed && ev.newcomerClaimed.length >= NEWCOMER_SSR_NEED;
}

export function claimNewcomerSsr(s: GameState, now: number, heroId: string): MResult<string[]> {
  const ev = ensureEvents(s, now);
  if (ev.newcomerSsrClaimed) return mfail("已領取過封神自選 SSR 禮匣");
  if (ev.newcomerClaimed.length < NEWCOMER_SSR_NEED) return mfail(`需先領取 ${NEWCOMER_SSR_NEED} 項封神之路里程碑`);
  if (!NEWCOMER_SSR_CHOICES.some((c) => c.id === heroId)) return mfail("無效的 SSR 選擇");
  const def = heroById.get(heroId)!;
  ev.newcomerSsrClaimed = true;
  const owned = s.heroes[heroId];
  if (!owned) {
    s.heroes[heroId] = { level: 1, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 };
    return mok([`封神大禮：獲得 SSR 神明「${def.name}」！`, "可到仙班使用「傳功」快速追上隊伍等級，並自由切換雙心法流派！"]);
  }
  owned.shards += 40;
  const dew = convertOverflow(s, heroId);
  return mok([`封神大禮：「${def.name}」化為 40 片魂魄碎片${dew ? `（溢出轉為仙露 +${fmtNum(dew)}）` : ""}！`]);
}

export function flipVaultTile(s: GameState, now: number, idx: number, rng: Rng): MResult<{ prize: VaultCell; lines: string[]; doubled: boolean }> {
  const ev = ensureEvents(s, now);
  if (!Number.isInteger(idx) || idx < 0 || idx >= 16) return mfail("無效的寶庫位置");
  if (ev.vaultOpened.includes(idx)) return mfail("這一格已經翻開了");
  if (ev.keys <= 0) return mfail("寶庫靈鑰不足（每日免費領取，或透過封神之路／魔潮無盡／兌換坊獲得）");
  ev.keys--;
  ev.vaultOpened.push(idx);
  const layout = vaultLayout(ev.vaultFloor, ev.vaultSeed);
  const cell = layout[idx]!;
  const doubled = ev.vaultDouble && cell.kind !== "double";
  const mult = doubled ? 2 : 1;
  if (doubled) ev.vaultDouble = false;
  const floorScale = 1 + (ev.vaultFloor - 1) * 0.15;
  const inc = incomeMult(s);
  const st = Math.max(5, s.maxCleared);
  const festBonus = currentFestival(now).focus === "vault" ? 1.5 : 1;
  const lines: string[] = [];

  switch (cell.kind) {
    case "portal": {
      ev.vaultFoundPortal = true;
      const tk = Math.max(1, Math.round(1 * mult));
      const tok = Math.round(40 * floorScale * festBonus * mult);
      s.ticket += tk; ev.tokens += tok;
      lines.push(`✨ 尋獲金鑰傳送門！天命符 +${tk}、盛典靈幣 +${tok}`, "現在可隨時前往下一層寶庫（獎勵更豐厚），或繼續翻完本層！");
      break;
    }
    case "double": {
      ev.vaultDouble = true;
      const tok = Math.round(15 * festBonus);
      ev.tokens += tok;
      lines.push(`⚡ 觸發「靈氣翻倍」！下一次翻牌獎勵直接 ×2（盛典靈幣 +${tok}）`);
      break;
    }
    case "ticket": {
      const n = 1 * mult;
      s.ticket += n;
      lines.push(`天命符 +${n}`);
      break;
    }
    case "jade": {
      const n = Math.round(20 * floorScale * mult);
      s.premium.jade += n;
      lines.push(`仙玉 +${n}`);
      break;
    }
    case "dew": {
      const n = Math.max(15, Math.round((18 + st * 0.8) * floorScale * inc.dew * mult));
      s.dew += n;
      lines.push(`仙露 +${fmtNum(n)}`);
      break;
    }
    case "gold": {
      const n = Math.max(400, Math.round(B.goldPerKill(st) * 45 * floorScale * inc.gold * mult));
      s.gold += n;
      lines.push(`靈石 +${fmtNum(n)}`);
      break;
    }
    case "tokens": {
      const n = Math.round(35 * floorScale * festBonus * mult);
      ev.tokens += n;
      lines.push(`盛典靈幣 +${n}`);
      break;
    }
    case "gear": {
      for (let i = 0; i < mult; i++) {
        const g = rollGear(s, Math.max(10, st + ev.vaultFloor * 4), rng);
        addGear(s, g);
      }
      lines.push(`獲得高階法器 ×${mult}`);
      break;
    }
  }
  if (doubled) lines[0] = `【靈氣翻倍 ×2】${lines[0]}`;
  return mok({ prize: cell, lines, doubled });
}

export function nextVaultFloor(s: GameState, now: number): MResult<number> {
  const ev = ensureEvents(s, now);
  if (!ev.vaultFoundPortal && ev.vaultOpened.length < 16) return mfail("先找到「金鑰傳送門」才能進入下一層");
  ev.vaultFloor++;
  ev.vaultOpened = [];
  ev.vaultFoundPortal = false;
  return mok(ev.vaultFloor);
}

export function claimBingoCell(s: GameState, now: number, idx: number): MResult<string[]> {
  const ev = ensureEvents(s, now);
  const c = BINGO_CELLS[idx];
  if (!c) return mfail("無效的星宿格");
  if (ev.bingoClaimed.includes(idx)) return mfail("此星宿已點亮");
  if (bingoProgress(s, c) < bingoNeed(s, c)) return mfail("尚未達成此星宿條件");
  ev.bingoClaimed.push(idx);
  const mult = currentFestival(now).focus === "bingo" ? 1.5 : 1;
  const tok = Math.round(c.tokens * mult);
  ev.tokens += tok;
  const lines = [`點亮星宿「${c.name}」：盛典靈幣 +${tok}`];
  // Check any newly completed lines!
  BINGO_LINES.forEach((line, li) => {
    if (!ev.bingoLines.includes(li) && line.every((cellIdx) => ev.bingoClaimed.includes(cellIdx))) {
      ev.bingoLines.push(li);
      const bonusTok = currentFestival(now).focus === "puzzle" ? 60 : 40;
      ev.tokens += bonusTok;
      s.ticket += 1;
      s.premium.jade += 25;
      lines.push(`🌟 星宿連線第 ${ev.bingoLines.length} 條！天命符 +1、仙玉 +25、盛典靈幣 +${bonusTok}`);
    }
  });
  if (!ev.bingoGrand && ev.bingoClaimed.length === 16) {
    ev.bingoGrand = true;
    s.ticket += 5;
    s.premium.jade += 150;
    ev.keys += 5;
    lines.push("👑 星宿全盤點亮大獎！天命符 +5、仙玉 +150、寶庫靈鑰 +5！");
  }
  return mok(lines);
}

export function buyEventShop(s: GameState, now: number, itemId: string, rng: Rng): MResult<string[]> {
  const ev = ensureEvents(s, now);
  const it = EVENT_SHOP.find((x) => x.id === itemId);
  if (!it) return mfail("找不到此商品");
  const bought = ev.shopBought[itemId] ?? 0;
  if (bought >= it.limit) return mfail("本期已達兌換上限");
  if (ev.tokens < it.cost) return mfail(`盛典靈幣不足（需 ${it.cost}）`);
  ev.tokens -= it.cost;
  ev.shopBought[itemId] = bought + 1;
  switch (it.kind) {
    case "ticket": s.ticket += it.amount; return mok([`兌換成功：天命符 +${it.amount}`]);
    case "key": ev.keys += it.amount; return mok([`兌換成功：寶庫靈鑰 +${it.amount}`]);
    case "dew": {
      const inc = incomeMult(s);
      const amt = Math.max(60, Math.round((B.offlineDewPerHour(Math.max(1, s.maxCleared)) / 60) * it.amount * inc.dew));
      s.dew += amt;
      return mok([`兌換成功：仙露 +${fmtNum(amt)}`]);
    }
    case "gear": {
      const g = rollGear(s, Math.max(35, s.maxCleared + 15), rng);
      addGear(s, g);
      return mok([`兌換成功：獲得 ${B.tierNames[g.tier]}階法器 ×1`]);
    }
    case "ssr_shard": {
      const ownedSsr = HEROES.filter((h) => h.rarity === "SSR" && s.heroes[h.id]);
      if (!ownedSsr.length) {
        s.premium.jade += 80;
        return mok(["尚無已擁有 SSR，改贈仙玉 +80！"]);
      }
      const pick = rng.pick(ownedSsr);
      s.heroes[pick.id]!.shards += it.amount;
      const dew = convertOverflow(s, pick.id);
      return mok([`兌換成功：「${pick.name}」魂魄碎片 +${it.amount}${dew ? `（溢出轉仙露 +${fmtNum(dew)}）` : ""}`]);
    }
  }
}

/** Count claimable rewards across 諸天盛典 (used for red dot badge) */
export function eventBadgeCount(s: GameState, now: number): number {
  const c = structuredClone(s);
  const ev = ensureEvents(c, now);
  let n = 0;
  for (const g of NEWCOMER_GOALS) if (!ev.newcomerClaimed.includes(g.id) && g.progress(c) >= g.need) n++;
  if (canClaimNewcomerSsr(c, now)) n++;
  for (const b of BINGO_CELLS) if (!ev.bingoClaimed.includes(b.idx) && bingoProgress(c, b) >= bingoNeed(c, b)) n++;
  if (ev.keys > 0) n++;
  return n;
}
