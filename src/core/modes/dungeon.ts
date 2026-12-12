// 副本 — four resource dungeons (gold, dew, gear, tickets) with daily entry limits, sequential levels, and sweep after clear.
import { B } from "../balance";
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

/** what level `level` of dungeon `id` pays */
export function dungeonReward(id: string, level: number): { gold: number; dew: number; ticket: number; gear: number } {
  const eq = dungeonStageEq(level);
  const z = { gold: 0, dew: 0, ticket: 0, gear: 0 };
  switch (id) {
    case "d_gold": z.gold = Math.floor(B.goldPerKill(eq) * 90); break;
    case "d_dew": z.dew = Math.floor(B.dewPerWin(eq) * 14 + level * 2); break;
    case "d_gear": z.gear = 2 + Math.floor(level / 8); z.gold = Math.floor(B.goldPerKill(eq) * 10); break;
    case "d_ticket": z.ticket = 1 + Math.floor(level / 6); z.gold = Math.floor(B.goldPerKill(eq) * 10); break;
  }
  return z;
}

function pay(s: GameState, id: string, level: number, rng: Rng): string[] {
  const r = dungeonReward(id, level);
  s.gold += r.gold; s.dew += r.dew; s.ticket += r.ticket;
  const lines: string[] = [];
  if (r.gold) lines.push(`靈石 +${r.gold}`);
  if (r.dew) lines.push(`仙露 +${r.dew}`);
  if (r.ticket) lines.push(`天命符 +${r.ticket}`);
  for (let i = 0; i < r.gear; i++) addGear(s, rollGear(s, dungeonStageEq(level), rng));
  if (r.gear) lines.push(`法器 ×${r.gear}`);
  return lines;
}

/** the entry is spent when the fight starts (a reload mid-fight does not refund it) */
export function prepareDungeon(s: GameState, id: string, level: number, rng: Rng): MResult<Challenge> {
  const d = B.dungeons.find((x) => x.id === id);
  if (!d) return mfail("沒有這個副本");
  if (!Number.isInteger(level) || level < 1 || level > unlockedLevel(s, id)) return mfail("尚未解鎖這一層");
  if (entriesLeft(s, id) <= 0) return mfail("今日次數已用完（每日重置）");
  s.dungeon.used[id] = (s.dungeon.used[id] ?? 0) + 1;
  track(s, "dungeon");
  const boss = isDungeonBoss(level);
  const title = `${d.name} 第 ${level} 層`;
  return mok({
    setup: { waves: themedWaves(dungeonStageEq(level), 1.0, boss, dungeonTheme(id)), limit: B.dungeonLimit, bgId: id, label: title, bossPhases: boss },
    title,
    onEnd: (won) => {
      if (!won) return { won, title: `${title} 失敗`, lines: ["今日次數已扣除。強化隊伍後再來。"] };
      if (level > (s.dungeon.cleared[id] ?? 0)) s.dungeon.cleared[id] = level;
      return { won, title: `${title} 通關`, lines: pay(s, id, level, rng) };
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
