// 連闖: fight new tower floors / new dungeon floors instantly, one after another, until the first loss.
// Playtest round 3: pushing the tower took ~50 taps of 「挑戰下一層」 for fights the player only watched, and
// the tower and new dungeon floors are pure stats, so the clicks added nothing. The first floor of each is still fought
// for real (the button opens once one floor is cleared), every floor is a full simulated fight with the current team,
// formation and tactic, and a loss costs nothing (tower floors retry freely; new dungeon floors are free).
import { fmtNum } from "../fmt";
import { B } from "../balance";
import { Battle } from "../battle";
import type { Rng } from "../rng";
import type { GameState } from "../types";
import { isNewFloor, prepareDungeon, unlockedLevel } from "./dungeon";
import { prepareTower } from "./tower";
import type { Challenge, MResult } from "./common";

/** most floors one press fights (keeps a press well under a second) */
export const PUSH_MAX = 30;

export interface PushReport { ok: boolean; lines: string[]; floors: number }

const purse = (s: GameState) => ({ dew: s.dew, gold: s.gold, ticket: s.ticket, gear: s.gear.length });
function gains(before: ReturnType<typeof purse>, s: GameState): string {
  const now = purse(s);
  const bits = [
    now.dew > before.dew ? `仙露 +${fmtNum(now.dew - before.dew)}` : "",
    now.gold > before.gold ? `靈石 +${fmtNum(now.gold - before.gold)}` : "",
    now.ticket > before.ticket ? `天命符 +${now.ticket - before.ticket}` : "",
    now.gear > before.gear ? `法器 ×${now.gear - before.gear}` : "",
  ].filter(Boolean);
  return bits.join("、");
}

/** one instant fight of a prepared challenge; true on a win */
function fight(s: GameState, c: MResult<Challenge>, rng: Rng): boolean | null {
  if (!c.ok) return null;
  const b = new Battle(s, 1, rng, c.value.setup);
  const won = b.runToEnd() === "win";
  c.value.onEnd(won, b);
  return won;
}

export const towerPushOpen = (s: GameState) => s.tower.best >= 1;

/** 試煉之塔・連闖: new floors until the first loss (or PUSH_MAX floors) */
export function pushTower(s: GameState, rng: Rng, max = PUSH_MAX): PushReport {
  if (!towerPushOpen(s)) return { ok: false, lines: ["先親自打過第 1 層，之後就能連闖"], floors: 0 };
  const before = purse(s), start = s.tower.best;
  let lost = 0;
  for (let i = 0; i < max; i++) {
    const floor = s.tower.best + 1;
    const won = fight(s, prepareTower(s, floor, rng), rng);
    if (won !== true) { lost = floor; break; }
  }
  const n = s.tower.best - start;
  if (!n) return { ok: false, lines: [`第 ${lost} 層打不過：先養成，或換陣法戰術再試`], floors: 0 };
  const lines = [`連闖 ${n} 層：第 ${start + 1}～${s.tower.best} 層${lost ? `，停在第 ${lost} 層` : `（一次最多 ${max} 層，可再按）`}`];
  const g = gains(before, s); if (g) lines.push(g);
  return { ok: true, lines, floors: n };
}

export const dungeonPushOpen = (s: GameState) => B.dungeons.some((d) => (s.dungeon.cleared[d.id] ?? 0) >= 1 && unlockedLevel(s, d.id) > (s.dungeon.cleared[d.id] ?? 0));

/** 副本・連闖: every dungeon already cleared once pushes its new floors (free) until its first loss */
export function pushDungeons(s: GameState, rng: Rng, max = PUSH_MAX): PushReport {
  if (!dungeonPushOpen(s)) return { ok: false, lines: ["先親自打過副本第 1 層，之後就能連闖新層"], floors: 0 };
  const before = purse(s), lines: string[] = [];
  let total = 0;
  for (const d of B.dungeons) {
    const from = s.dungeon.cleared[d.id] ?? 0;
    if (from < 1) continue;
    let lost = 0;
    for (let i = 0; i < max; i++) {
      const lv = unlockedLevel(s, d.id);
      if (!isNewFloor(s, d.id, lv)) break; // every floor cleared
      const won = fight(s, prepareDungeon(s, d.id, lv, rng), rng);
      if (won !== true) { lost = lv; break; }
    }
    const n = (s.dungeon.cleared[d.id] ?? 0) - from;
    total += n;
    if (n) lines.push(`${d.name}：新通關 ${n} 層（到第 ${from + n} 層）${lost ? `，第 ${lost} 層打不過` : ""}`);
    else if (lost) lines.push(`${d.name}：第 ${lost} 層打不過`);
  }
  if (!total) return { ok: false, lines: [lines.length ? `新層都打不過：${lines.join("；")}` : "沒有可連闖的新層"], floors: 0 };
  const g = gains(before, s); if (g) lines.push(`首通獎勵：${g}`);
  lines.push("新層不扣次數；之後用掃蕩領完整獎勵");
  return { ok: true, lines, floors: total };
}
