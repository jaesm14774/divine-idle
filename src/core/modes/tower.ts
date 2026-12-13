// 試煉之塔 — endless floors, one fight per floor, 45 s limit (60 s on boss floors).
// Floors are deterministic (own RNG per floor) so a retry fights the same enemies.
import { B } from "../balance";
import { fmtNum } from "../fmt";
import { incomeMult } from "../formulas";
import { addGear, rollGear } from "../game";
import type { Rng } from "../rng";
import type { GameState } from "../types";
import { themedWaves, towerStageEq, mfail, mok, type Challenge, type MResult, type Theme } from "./common";
import { track } from "./daily";

/** six floor themes in rotation (原創): floor n uses theme (n - 1) % 6 */
export const TOWER_THEMES: Theme[] = [
  { id: "t_swarm", name: "鬼群潮", tip: "第一種怪成群：集火拆團，或用範圍技能。", waves: ["AAA", "AAAA", "AAAA"] },
  { id: "t_tough", name: "硬骨頭", tip: "第二種怪為主：看牠的特性決定用技能還是灼燒。", waves: ["BBB", "BBBB", "BBBB"] },
  { id: "t_back", name: "後排殺手", tip: "第三種怪藏在後面：用「後排優先」或「威脅優先」戰術。", waves: ["ACC", "AACC", "ACCC"] },
  { id: "t_pair", name: "雙雄並立", tip: "兩種特性互相掩護：先殺會增益同伴的那種。", waves: ["AAB", "ABBC", "AABB"] },
  { id: "t_heal", name: "療陣", tip: "有支援型怪混在硬怪裡：先處理支援，再慢慢磨。", waves: ["BCC", "ABCC", "BBCC"] },
  { id: "t_all", name: "百鬼夜行", tip: "三種特性全到齊：看謎題卡，決定先殺誰。", waves: ["ABC", "AABC", "ABBC"] },
];
export const towerTheme = (floor: number): Theme => TOWER_THEMES[(Math.max(1, floor) - 1) % TOWER_THEMES.length] as Theme;

export const isTowerBoss = (floor: number) => floor % B.tower.bossEvery === 0;

export function towerReward(floor: number, s?: GameState): { dew: number; ticket: number; gold: number; gear: boolean } {
  const eq = towerStageEq(floor);
  const boss = isTowerBoss(floor);
  const m = s ? incomeMult(s) : { gold: 1, dew: 1 };
  return {
    dew: Math.floor((4 + floor * 0.8) * (boss ? 2 : 1) * m.dew),
    ticket: floor % 5 === 0 ? (boss ? 2 : 1) : 0,
    gold: Math.floor(B.goldPerKill(eq) * (boss ? 60 : 25) * m.gold),
    gear: boss,
  };
}

/** prepare the fight for `floor` (the next uncleared floor, or any floor already cleared: replays pay nothing) */
export function prepareTower(s: GameState, floor: number, rng: Rng): MResult<Challenge> {
  if (!Number.isInteger(floor) || floor < 1) return mfail("沒有這一層");
  if (floor > s.tower.best + 1) return mfail("需先通關前一層");
  const boss = isTowerBoss(floor);
  const setup = {
    waves: themedWaves(towerStageEq(floor), B.tower.strength, boss, towerTheme(floor), false),
    limit: boss ? B.tower.bossLimit : B.tower.limit,
    bgId: "tower", label: `試煉之塔 第 ${floor} 層`, bossPhases: boss,
  };
  track(s, "tower");
  return mok({
    setup, title: `試煉之塔 第 ${floor} 層`,
    onEnd: (won) => {
      if (!won) return { won, title: `第 ${floor} 層挑戰失敗`, lines: ["強化隊伍、升星或換法器後再來。每層可無限重試。"] };
      if (floor <= s.tower.best) return { won, title: `第 ${floor} 層通關`, lines: ["已通關過的樓層沒有獎勵。"] };
      s.tower.best = floor;
      const r = towerReward(floor, s);
      s.dew += r.dew; s.ticket += r.ticket; s.gold += r.gold;
      const lines = [`仙露 +${fmtNum(r.dew)}`, `靈石 +${fmtNum(r.gold)}`];
      if (r.ticket) lines.push(`天命符 +${r.ticket}`);
      if (r.gear) { const g = rollGear(s, towerStageEq(floor), rng); addGear(s, g); lines.push("獲得法器 ×1"); }
      return { won, title: `第 ${floor} 層首次通關`, lines };
    },
  });
}
