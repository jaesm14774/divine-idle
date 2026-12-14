// 世界王 — daily-rotating endless-HP boss with limited daily attempts; score is total damage dealt in 60 seconds.
// Single-player build: reward tiers scale from an ordinary stage boss's HP at the player's current progression.
import { Battle } from "../battle";
import { extraBought, perks } from "../vip";
import { B } from "../balance";
import { CHAPTERS, enemyById } from "../data";
import { enemyStats, incomeMult } from "../formulas";
import { fmtNum } from "../fmt";
import type { Rng } from "../rng";
import { dayKey } from "../game";
import type { GameState } from "../types";
import { mfail, mok, monsterFoe, type Challenge, type MResult } from "./common";

const W = B.worldBoss;
export const wbUnlocked = (s: GameState) => s.maxCleared >= W.minStage;
/** which chapter boss is the world boss on `now`'s day (rotates through the five chapters) */
export const wbBossId = (now: number): string => (CHAPTERS[((dayKey(now) % CHAPTERS.length) + CHAPTERS.length) % CHAPTERS.length] as { boss: string }).boss;
/** the strength the day is played at: frozen at the first attempt of the day, so targets and rewards do not move under you when a stage clear raises maxCleared */
// fought at 85% of the record stage (the rift's rule): a team that is stuck at its record cannot beat one stage boss there, so the
// boss at the record itself wiped late teams in 10–16 s for 0–1 tiers (playtest round 5); at 85% they last ~20–35 s for 1–4 tiers
export const wbEqFor = (s: GameState) => Math.max(W.minStage, Math.round(s.maxCleared * W.stageScale));
export const wbStageEq = (s: GameState) => s.worldBoss.eq > 0 ? s.worldBoss.eq : wbEqFor(s);
/** one ordinary stage boss's HP at this strength: the unit the tiers are measured in */
// counted with the campaign's HP and late toughness, the same as the boss you actually fight: bare stats made every tier a formality
export const wbUnit = (s: GameState) => Math.floor(enemyStats("boss", wbStageEq(s)).hp * B.campaignHp * B.campaignTough(wbStageEq(s)));
export const wbTarget = (s: GameState, i: number) => Math.floor(wbUnit(s) * (W.tiers[i] as { x: number }).x);

/** a new day gives back the attempts and clears the claim list; the clock only ever moves forward (the same rule as the quick patrol).
 *  Attempts left unused (and whole days missed) carry over, up to W.carryMax, so skipping a day does not throw them away. */
export function wbRoll(s: GameState, now: number): void {
  const d = dayKey(now);
  if (d > s.worldBoss.day) {
    const wb = s.worldBoss;
    const left = Math.max(0, W.attempts + perks(s).wb + (wb.carry ?? 0) - wb.used);
    const carry = wbUnlocked(s) ? Math.min(W.carryMax, left + Math.max(0, d - wb.day - 1) * W.attempts) : 0;
    s.worldBoss = { day: d, used: 0, best: 0, claimed: [], top: wb.top, eq: 0, carry };
  }
}
/** today's attempts: base + VIP perk + extra attempts bought with 仙玉 + attempts carried from earlier days */
export const wbAttemptsMax = (s: GameState, now: number) => W.attempts + perks(s).wb + extraBought(s, "wb", now) + (s.worldBoss.carry ?? 0);
export const wbAttemptsLeft = (s: GameState, now: number) => { wbRoll(s, now); return Math.max(0, wbAttemptsMax(s, now) - s.worldBoss.used); };
export const wbReady = (s: GameState, now: number): number[] => {
  wbRoll(s, now);
  return W.tiers.map((_, i) => i).filter((i) => !s.worldBoss.claimed.includes(i) && s.worldBoss.best >= wbTarget(s, i));
};
export const wbTierReward = (s: GameState, i: number) => {
  const t = W.tiers[i] as { dew: number; ticket: number; goldK: number };
  const m = incomeMult(s);
  return { dew: Math.floor(t.dew * m.dew), ticket: t.ticket, gold: Math.floor(B.goldPerKill(wbStageEq(s)) * t.goldK * m.gold) };
};

export function prepareWorldBoss(s: GameState, now: number, _rng: Rng): MResult<Challenge> {
  if (!wbUnlocked(s)) return mfail(`通關第 ${W.minStage} 關後開放世界王`);
  if (wbAttemptsLeft(s, now) <= 0) return mfail("今日挑戰次數已用完");
  if (s.worldBoss.eq <= 0) s.worldBoss.eq = wbEqFor(s);
  s.worldBoss.used++;
  const dayAtStart = s.worldBoss.day;
  const id = wbBossId(now);
  const foe = monsterFoe(id, wbStageEq(s), W.strength);
  foe.stats = { ...foe.stats, hp: 1e13 }; // never dies inside the time limit: the fight ends on the clock, and the damage is the result
  const name = enemyById.get(id)?.name ?? "世界王";
  return mok({
    setup: { waves: [[foe]], limit: W.limit, bgId: "tower", label: `世界王・${name}`, breakWindow: W.breakWindow },
    title: `世界王・${name}`,
    onEnd: (_won, battle) => {
      const dmg = Math.floor(battle?.dmgDealt ?? 0);
      const wb = s.worldBoss;
      // the UTC day turned while the fight was running: that day's record is gone, and the damage must not be credited to a different boss's day
      if (wb.day !== dayAtStart) return { won: false, neutral: true, title: `${name}　跨日`, lines: [`本次傷害 ${dmg.toLocaleString("en-US")}，但挑戰途中日期已更新（UTC 0 點），這一場不計分。`] };
      const bestBefore = wb.best;
      wb.best = Math.max(wb.best, dmg); wb.top = Math.max(wb.top, wb.best);
      const unit = wbUnit(s);
      const lines = [`本次傷害 ${dmg.toLocaleString("en-US")}（${(dmg / unit).toFixed(1)} 隻同級 Boss 的血量）`,
        dmg > bestBefore ? `刷新今日最佳（原 ${bestBefore.toLocaleString("en-US")}）` : `今日最佳 ${wb.best.toLocaleString("en-US")}`];
      const ready = wbReady(s, now).length;
      const n = battle?.interrupts ?? 0;
      lines.push(n ? `打斷魔威 ${n} 次，每次露出 ${W.breakWindow.dur} 秒破綻（傷害 ×${W.breakWindow.mult}）` : "這場沒有打斷魔威：帶有眩暈或沉默技能的神明，分數會高很多");
      if (ready) lines.push(`有 ${ready} 階獎勵可領取（回到「世界王」頁）`);
      return { won: dmg > 0, neutral: true, title: `${name}　傷害 ${dmg.toLocaleString("en-US")}`, lines };
    },
  });
}

export type WbResult = { ok: true; lines: string[] } | { ok: false; msg: string };
export function claimWbTier(s: GameState, now: number, i: number): WbResult {
  wbRoll(s, now);
  if (!Number.isInteger(i) || i < 0 || i >= W.tiers.length) return { ok: false, msg: "沒有這個獎勵" };
  if (s.worldBoss.claimed.includes(i)) return { ok: false, msg: "已領取" };
  if (s.worldBoss.best < wbTarget(s, i)) return { ok: false, msg: "傷害還不夠" };
  s.worldBoss.claimed.push(i);
  const r = wbTierReward(s, i);
  s.dew += r.dew; s.ticket += r.ticket; s.gold += r.gold;
  return { ok: true, lines: [`第 ${i + 1} 階：仙露 +${fmtNum(r.dew)}${r.ticket ? `　天命符 +${r.ticket}` : ""}${r.gold ? `　靈石 +${fmtNum(r.gold)}` : ""}`] };
}
export function claimWbAll(s: GameState, now: number): WbResult {
  const lines: string[] = [];
  for (const i of wbReady(s, now)) { const r = claimWbTier(s, now, i); if (r.ok) lines.push(...r.lines); }
  return lines.length ? { ok: true, lines: [`領取世界王 ${lines.length} 階`, ...lines] } : { ok: false, msg: "沒有可領的世界王獎勵" };
}

/** 快速挑戰 opens after the first real fight: the 60 s animation is the spectacle, not a chore to repeat three times a day */
export const wbQuickOpen = (s: GameState) => s.worldBoss.top > 0;
/** fight every attempt left instantly (the same deterministic battle, run to its end without drawing), then claim what the best run earned */
export function quickWorldBoss(s: GameState, now: number, rng: Rng): WbResult {
  if (!wbUnlocked(s)) return { ok: false, msg: `通關第 ${W.minStage} 關後開放世界王` };
  if (!wbQuickOpen(s)) return { ok: false, msg: "先親自打一場世界王，之後就能快速挑戰" };
  const dmgs: number[] = [];
  while (wbAttemptsLeft(s, now) > 0) {
    const c = prepareWorldBoss(s, now, rng);
    if (!c.ok) break;
    const b = new Battle(s, 1, rng, c.value.setup);
    b.runToEnd();
    c.value.onEnd(false, b);
    dmgs.push(Math.floor(b.dmgDealt));
  }
  if (!dmgs.length) return { ok: false, msg: "今日挑戰次數已用完" };
  const unit = wbUnit(s);
  const lines = [`快速挑戰 ${dmgs.length} 次：最高 ${Math.max(...dmgs).toLocaleString("en-US")}（${(s.worldBoss.best / unit).toFixed(1)} 隻同級 Boss 的血量）`];
  const claimed = claimWbAll(s, now);
  if (claimed.ok) lines.push(...claimed.lines);
  return { ok: true, lines };
}
