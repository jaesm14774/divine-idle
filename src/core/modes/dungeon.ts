// 副本 — four resource dungeons (gold, dew, gear, tickets): pushing a new floor is free, farming a cleared floor (fight or sweep) uses one of the daily entries.
import { B } from "../balance";
import { fmtNum } from "../fmt";
import { incomeMult } from "../formulas";
import { addGear, rollGear } from "../game";
import type { Rng } from "../rng";
import type { GameState } from "../types";
import { themedWaves, mfail, mok, type Challenge, type MResult, type Theme } from "./common";
import { track } from "./daily";

/** each dungeon has its own signature composition (原創) — and no two share a seed, so d_dew and d_gear no longer fight the same monsters */
export const DUNGEON_THEMES: Record<string, Theme> = {
  d_gold: { id: "d_gold", name: "守財陣", tip: "硬怪與群怪混編：集火拆團，技能收尾。", waves: ["AAB", "AABB", "ABBB"] },
  d_dew: { id: "d_dew", name: "仙池水怪", tip: "後排支援很多：用「後排優先」或「威脅優先」戰術。", waves: ["BCC", "ACCC", "ABCC"] },
  d_gear: { id: "d_gear", name: "熔爐群魔", tip: "第一種怪數量很多：範圍技能最划算。", waves: ["AAA", "AAAB", "AAAB"] },
  d_ticket: { id: "d_ticket", name: "祭壇三煞", tip: "三種特性混合：看清楚再決定先殺誰。", waves: ["ABC", "ABCC", "AABC"] },
};
export const dungeonTheme = (id: string): Theme => DUNGEON_THEMES[id] ?? (DUNGEON_THEMES.d_ticket as Theme);

export const dungeonStageEq = (level: number) => B.dungeonBaseStage + B.dungeonStagePerLevel * level;
export const isDungeonBoss = (level: number) => level % 5 === 0;
export const entriesLeft = (s: GameState, id: string) => Math.max(0, B.dungeonEntriesPerDay - (s.dungeon.used[id] ?? 0));
export const unlockedLevel = (s: GameState, id: string) => Math.min(B.dungeonLevels, (s.dungeon.cleared[id] ?? 0) + 1);

/** idle income per minute at stage `eq`: the yardstick dungeon rewards are priced in, so a run stays worth the same share of your income at every stage */
export const idleGoldPerMin = (eq: number) => B.goldPerKill(eq) * B.killsPerSec * 60;
export const idleDewPerMin = (eq: number) => B.offlineDewPerHour(eq) / 60;

/** the stage a floor is priced at: its own, except the last floor, which keeps up with the player's best stage */
export const dungeonPriceEq = (level: number, s?: GameState) =>
  s && level >= B.dungeonLevels ? Math.max(dungeonStageEq(level), Math.round(Math.max(1, s.maxCleared) * B.dungeonTopPriceShare)) : dungeonStageEq(level);

/** what level `level` of dungeon `id` pays; with the player's state, their income talents count, as they do for idle income */
export function dungeonReward(id: string, level: number, s?: GameState): { gold: number; dew: number; ticket: number; gear: number } {
  const eq = dungeonPriceEq(level, s);
  const m = s ? incomeMult(s) : { gold: 1, dew: 1 };
  const z = { gold: 0, dew: 0, ticket: 0, gear: 0 };
  const side = Math.floor(idleGoldPerMin(eq) * B.dungeonSideMinutes * m.gold);
  switch (id) {
    case "d_gold": z.gold = Math.floor(idleGoldPerMin(eq) * B.dungeonMainMinutes * m.gold); break;
    case "d_dew": z.dew = Math.floor(idleDewPerMin(eq) * B.dungeonMainMinutes * m.dew); break;
    case "d_gear": z.gear = 2 + Math.floor(level / 8); z.gold = side; break;
    case "d_ticket": z.ticket = 1 + Math.floor(level / 6); z.gold = side; break;
  }
  return z;
}

/** what the free first clear of a new floor pays: a share of a run, never less than one of each item the run gives */
export function firstClearReward(id: string, level: number, s?: GameState): ReturnType<typeof dungeonReward> {
  const r = dungeonReward(id, level, s);
  const cut = (n: number) => (n > 0 ? Math.max(1, Math.floor(n * B.dungeonFirstClearShare)) : 0);
  return { gold: cut(r.gold), dew: cut(r.dew), ticket: cut(r.ticket), gear: cut(r.gear) };
}

/** a floor you have never cleared: pushing it is free and a loss costs nothing, so the daily tries only go to farming */
export const isNewFloor = (s: GameState, id: string, level: number) => level > (s.dungeon.cleared[id] ?? 0);

function pay(s: GameState, id: string, level: number, rng: Rng, first = false): string[] {
  const r = first ? firstClearReward(id, level, s) : dungeonReward(id, level, s);
  s.gold += r.gold; s.dew += r.dew; s.ticket += r.ticket;
  const lines: string[] = [];
  if (r.gold) lines.push(`靈石 +${fmtNum(r.gold)}`);
  if (r.dew) lines.push(`仙露 +${fmtNum(r.dew)}`);
  if (r.ticket) lines.push(`天命符 +${r.ticket}`);
  for (let i = 0; i < r.gear; i++) addGear(s, rollGear(s, dungeonStageEq(level), rng));
  if (r.gear) lines.push(`法器 ×${r.gear}`);
  return lines;
}

/** an entry is spent when a fight on a cleared floor starts (a reload mid-fight does not refund it); new floors are free */
export function prepareDungeon(s: GameState, id: string, level: number, rng: Rng): MResult<Challenge> {
  const d = B.dungeons.find((x) => x.id === id);
  if (!d) return mfail("沒有這個副本");
  if (!Number.isInteger(level) || level < 1 || level > unlockedLevel(s, id)) return mfail("尚未解鎖這一層");
  const fresh = isNewFloor(s, id, level);
  if (!fresh && entriesLeft(s, id) <= 0) return mfail("今日次數已用完（每日重置）；挑戰新層不需要次數");
  if (!fresh) s.dungeon.used[id] = (s.dungeon.used[id] ?? 0) + 1;
  track(s, "dungeon");
  const boss = isDungeonBoss(level);
  const title = `${d.name} 第 ${level} 層`;
  return mok({
    setup: { waves: themedWaves(dungeonStageEq(level), 1.0, boss, dungeonTheme(id)), limit: B.dungeonLimit, bgId: id, label: title, bossPhases: boss },
    title,
    onEnd: (won) => {
      if (!won) return { won, title: `${title} 失敗`, lines: [fresh ? "新層挑戰不扣次數，強化隊伍後隨時再來。" : "今日次數已扣除。強化隊伍後再來。"] };
      if (level > (s.dungeon.cleared[id] ?? 0)) s.dungeon.cleared[id] = level;
      return { won, title: `${title} 通關`, lines: [...pay(s, id, level, rng, fresh), ...(fresh ? ["首次通關（不扣次數）：之後重打或掃蕩這層領完整獎勵"] : [])] };
    },
  });
}

/** instant clear of the highest cleared level; costs one entry */
export function sweepDungeon(s: GameState, id: string, rng: Rng): MResult<string[]> {
  const d = B.dungeons.find((x) => x.id === id);
  if (!d) return mfail("沒有這個副本");
  const lv = s.dungeon.cleared[id] ?? 0;
  if (lv < 1) return mfail("需先通關一次才能掃蕩");
  if (entriesLeft(s, id) <= 0) return mfail("今日次數已用完（每日重置）");
  s.dungeon.used[id] = (s.dungeon.used[id] ?? 0) + 1;
  track(s, "dungeon");
  return mok(pay(s, id, lv, rng));
}
