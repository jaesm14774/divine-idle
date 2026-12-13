// 每日任務 / 簽到 / 日期重置.
// Activity-point milestones (50/100/150/200/280) and 7-day consecutive sign-in rewards.
// Day boundary is UTC midnight (00:00 UTC).
// NOTE: this module must not import ./game (game.ts imports `track` from here).
import { B } from "../balance";
import { fmtNum } from "../fmt";
import type { GameState } from "../types";
import { mfail, mok, type MResult } from "./common";
import { addPassXp, rollPremium } from "../premium";
import { idleRatePerHour } from "../formulas";

const dayOf = (now: number) => Math.floor(now / 86_400_000);

/** count progress for today's tasks; capped so a task never overflows */
export function track(s: GameState, key: string, n = 1): void {
  const t = B.daily.tasks.find((x) => x.id === key);
  if (!t) return;
  s.daily.progress[key] = Math.min(t.need, (s.daily.progress[key] ?? 0) + n);
}

/** move every per-day counter to today. Only ever moves forward, so a rewound clock cannot refresh a quota. */
export function rollDays(s: GameState, now: number): boolean {
  const today = dayOf(now);
  let changed = false;
  if (today > s.daily.day) { s.daily.day = today; s.daily.progress = {}; s.daily.done = []; s.daily.milestones = []; changed = true; }
  if (today > s.dungeon.day) { s.dungeon.day = today; s.dungeon.used = {}; changed = true; }
  if (today > s.arena.day) {
    // unused tickets (and whole missed days) carry over, up to B.arena.carryMax
    const left = Math.max(0, B.arena.ticketsPerDay + (s.arena.carry ?? 0) - s.arena.used);
    s.arena.carry = Math.min(B.arena.carryMax, left + Math.max(0, today - s.arena.day - 1) * B.arena.ticketsPerDay);
    s.arena.day = today; s.arena.used = 0; s.arena.refresh = 0; changed = true;
  }
  if (s.rift && today > s.rift.day) { s.rift.day = today; s.rift.used = 0; changed = true; }
  if (s.premium) rollPremium(s, now);
  if (s.duel && today > s.duel.day) { s.duel.day = today; s.duel.used = 0; changed = true; }
  if (s.peak && today > s.peak.day) { s.peak.day = today; s.peak.used = 0; s.peak.scouted = 0; s.peak.refresh = 0; changed = true; }
  return changed;
}

export const points = (s: GameState) => B.daily.tasks.reduce((p, t) => p + (s.daily.done.includes(t.id) ? t.pts : 0), 0);

export function claimTask(s: GameState, id: string): MResult<number> {
  const t = B.daily.tasks.find((x) => x.id === id);
  if (!t) return mfail("沒有這個任務");
  if (s.daily.done.includes(id)) return mfail("已領取");
  if ((s.daily.progress[id] ?? 0) < t.need) return mfail("尚未完成");
  s.daily.done.push(id);
  addPassXp(s, t.pts);
  return mok(t.pts);
}

/** 活躍度 and 簽到 rewards grow with progress: each flat amount is also worth some minutes of idle income at the best stage
 *  (靈石: amount / 200 minutes, 仙露: amount minutes), and the bigger of the two is paid. Flat 3000 靈石 was nothing after
 *  stage 100 (sixth playtest); now it stays worth about the same share of a day. */
export function scaledReward(s: GameState, r: { gold: number; dew: number; ticket: number }): { gold: number; dew: number; ticket: number } {
  // the player's own idle rate at their best stage, talents included (a 天命 gold_pct build used to see these lag far behind idle income)
  const rate = idleRatePerHour(s, Math.max(1, s.maxCleared));
  return {
    gold: r.gold ? Math.max(r.gold, Math.floor(rate.gold / 60 * r.gold / 200)) : 0,
    dew: r.dew ? Math.max(r.dew, Math.floor(rate.dew / 60 * r.dew)) : 0,
    ticket: r.ticket,
  };
}

export function claimMilestone(s: GameState, pts: number): MResult<string[]> {
  const m = B.daily.milestones.find((x) => x.pts === pts);
  if (!m) return mfail("沒有這個獎勵");
  if (s.daily.milestones.includes(pts)) return mfail("已領取");
  if (points(s) < pts) return mfail("活躍度不足");
  s.daily.milestones.push(pts);
  const g = scaledReward(s, m);
  s.gold += g.gold; s.dew += g.dew; s.ticket += g.ticket;
  // 仙玉 trickles in from play too: every activity milestone gives a little
  const jade = Math.round(pts / 5);
  if (s.premium) s.premium.jade += jade;
  return mok([...rewardLines(g), `仙玉 +${jade}`]);
}

export const signedToday = (s: GameState, now: number) => s.daily.signin.lastDay === dayOf(now);
/** which of the 7 sign-in days the next claim will be (1..7) */
export function nextSignDay(s: GameState, now: number): number {
  const today = dayOf(now);
  if (s.daily.signin.lastDay === today) return ((s.daily.signin.streak - 1) % 7) + 1;
  return s.daily.signin.lastDay === today - 1 ? (s.daily.signin.streak % 7) + 1 : 1;
}

export function claimSignin(s: GameState, now: number): MResult<string[]> {
  const today = dayOf(now);
  if (s.daily.signin.lastDay >= today) return mfail("今日已簽到");
  const day = nextSignDay(s, now);
  s.daily.signin.streak = s.daily.signin.lastDay === today - 1 ? s.daily.signin.streak + 1 : 1;
  s.daily.signin.lastDay = today;
  const r = scaledReward(s, B.daily.signin[day - 1] as { gold: number; dew: number; ticket: number });
  s.gold += r.gold; s.dew += r.dew; s.ticket += r.ticket;
  return mok([`第 ${day} 天簽到`, ...rewardLines(r)]);
}

function rewardLines(r: { gold: number; dew: number; ticket: number }): string[] {
  const l: string[] = [];
  if (r.gold) l.push(`靈石 +${fmtNum(r.gold)}`);
  if (r.dew) l.push(`仙露 +${fmtNum(r.dew)}`);
  if (r.ticket) l.push(`天命符 +${r.ticket}`);
  return l;
}
