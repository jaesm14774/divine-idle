// 周天試煉 (原創) — a weekly rotating trial for the long middle game: each week brings one rule that changes how fights
// play (burns doubled, healing weakened, the back row exposed …), five waves to fight through, unlimited retries, and
// a local record of the best score and of past weeks. Rewards are paid by score tier, once per week.
// Pure and deterministic: the week comes from the clock passed in, the strength is frozen at the first attempt of the week.
import { B } from "../balance";
import type { Battle, DuelRules, FoeSpec, RunBonus } from "../battle";
import { chapterOf } from "../data";
import { fmtNum } from "../fmt";
import { incomeMult } from "../formulas";
import type { Mods } from "../formation";
import { dayKey } from "../game";
import type { GameState } from "../types";
import { mfail, mok, monsterFoe, type Challenge, type MResult } from "./common";

const W = B.weekly;

/** one week's rule. Wave letters: A / B / C = the chapter's three ordinary monsters, K = the chapter boss */
export interface WeeklyRule {
  id: string; name: string; desc: string; tip: string;
  waves: [string, string, string, string, string];
  bonus?: RunBonus; rules?: DuelRules; allyMods?: Mods;
}

export const WEEKLY_RULES: WeeklyRule[] = [
  { id: "w_fire", name: "焚天週", desc: "雙方灼燒傷害加倍；你的技能命中後會留下灼燒。", tip: "帶灼燒型神明，也要帶淨化，敵方的灼燒一樣加倍。",
    waves: ["AAA", "AAB", "ABB", "ABBC", "KAB"], rules: { dotMult: 1 }, bonus: { skillBurn: 0.25 } },
  { id: "w_wither", name: "枯榮週", desc: "所有治療減弱 60%，但每擊殺一隻怪，全隊回 6% 生命。", tip: "治療不可靠，改帶護盾，或用範圍技能多殺來回血。",
    waves: ["AAAA", "AABB", "BBC", "AABC", "KBC"], rules: { healMult: 0.4 }, bonus: { killHeal: 0.06 } },
  { id: "w_gale", name: "疾風週", desc: "雙方速度 +30%，技能冷卻縮短 15%。", tip: "節奏變快，眩暈與打斷的時機更重要。",
    waves: ["ACC", "ABC", "AACC", "BBCC", "KCC"], rules: { spd: 0.3, cdr: 0.15 } },
  { id: "w_back", name: "破陣週", desc: "後排單位受到的傷害 +40%（雙方都一樣）。", tip: "保護好自己的後排，也用「後排優先」戰術先拆敵方支援。",
    waves: ["ACC", "BCC", "ABCC", "ACCC", "KCC"], rules: { backTaken: 0.4 } },
  { id: "w_ult", name: "神通週", desc: "開場神通氣就有一半，充能速度 +50%。", tip: "神通會放好幾次：留給 Boss 那一波效果最好。",
    waves: ["AAB", "ABB", "BBB", "ABBC", "KBB"], rules: { ultStart: 50 }, bonus: { ultGain: 1.5 } },
  { id: "w_cycle", name: "相剋週", desc: "陣營相剋的加成與懲罰變成兩倍。", tip: "看清每一波的陣營，用剋制它的神明出戰。",
    waves: ["AAA", "BBB", "CCC", "ABC", "KABC"], rules: { adv: 2 } },
  { id: "w_brink", name: "背水週", desc: "全隊生命 -20%，但生命低於一半時傷害 +50%。", tip: "坦克先頂住，輸出殘血時反而最痛。",
    waves: ["AAB", "AABB", "ABBB", "BBBC", "KAB"], allyMods: { hp_pct: -0.2 }, bonus: { lowHpDmg: 0.5 } },
  { id: "w_reap", name: "斬首週", desc: "對生命低於 30% 的敵人傷害 +40%；每波開場全隊獲得 8% 護盾。", tip: "收頭很快：先把每隻怪壓到殘血，再一起收掉。",
    waves: ["AAAA", "ABBB", "AABC", "ABCC", "KAC"], bonus: { execute: 0.4, waveShield: 0.08 } },
];

/** weeks start on Monday 00:00 UTC (day 0 of the epoch was a Thursday) */
export const weekKey = (now: number) => Math.floor((dayKey(now) + 3) / 7);
export const weeklyRule = (week: number): WeeklyRule => WEEKLY_RULES[((week % WEEKLY_RULES.length) + WEEKLY_RULES.length) % WEEKLY_RULES.length] as WeeklyRule;
/** milliseconds until next Monday 00:00 UTC */
export const weekEndsIn = (now: number) => (weekKey(now) + 1) * 7 * 86_400_000 - 3 * 86_400_000 - now;

export const weeklyUnlocked = (s: GameState) => s.maxCleared >= W.minStage;
export const weeklyStageEq = (s: GameState) => s.weekly.eq > 0 ? s.weekly.eq : Math.max(W.minStage, s.maxCleared);

/** a new week archives the last one (if it was played) and starts fresh; the clock only ever moves forward */
export function weeklyRoll(s: GameState, now: number): void {
  const wk = weekKey(now);
  const w = s.weekly;
  if (wk <= w.week) return;
  const history = w.tries > 0 ? [{ week: w.week, rule: weeklyRule(w.week).id, best: w.best }, ...w.history].slice(0, W.historyMax) : w.history;
  s.weekly = { week: wk, eq: 0, best: 0, tries: 0, claimed: [], top: w.top, history };
}

/**
 * The score of one run, 0 to 6200: each cleared wave is worth 1000, the wave you fell in counts by how much of its
 * HP you took off, and a full clear adds 10 points per second left on the clock (so a faster clear always ranks higher).
 */
export function weeklyScore(won: boolean, wavesCleared: number, partial: number, timeLeft: number): number {
  if (won) return W.waves * 1000 + Math.floor(Math.max(0, timeLeft) * 10);
  const p = Math.min(0.999, Math.max(0, partial));
  return Math.min(W.waves * 1000 - 1, Math.floor((Math.max(0, Math.min(W.waves - 1, wavesCleared)) + p) * 1000));
}

/** read a finished battle into a score */
export function scoreOf(won: boolean, b: Battle | undefined): number {
  if (!b) return 0;
  if (won) return weeklyScore(true, W.waves, 0, b.limit - b.t);
  const max = b.enemies.reduce((a, e) => a + e.maxHp, 0);
  const left = b.enemies.reduce((a, e) => a + Math.max(0, e.alive ? e.hp : 0), 0);
  return weeklyScore(false, b.wave, max > 0 ? 1 - left / max : 0, 0);
}

export const weeklyTierReward = (s: GameState, i: number) => {
  const t = W.tiers[i] as { score: number; dew: number; ticket: number; goldK: number };
  const m = incomeMult(s);
  return { dew: Math.floor(t.dew * m.dew), ticket: t.ticket, gold: Math.floor(B.goldPerKill(weeklyStageEq(s)) * t.goldK * m.gold) };
};
export const weeklyReady = (s: GameState, now: number): number[] => {
  weeklyRoll(s, now);
  return W.tiers.map((_, i) => i).filter((i) => !s.weekly.claimed.includes(i) && s.weekly.best >= (W.tiers[i] as { score: number }).score);
};

function waves(stageEq: number, rule: WeeklyRule): FoeSpec[][] {
  const ch = chapterOf(Math.max(1, Math.round(stageEq)));
  return rule.waves.map((letters, w) => {
    const k = (W.strength[w] as number);
    return [...letters].map((l) => monsterFoe(l === "K" ? ch.boss : ch.enemies[l.charCodeAt(0) - 65] as string, stageEq, k));
  });
}

/** retries are free: the score is the record, and each tier pays once a week */
export function prepareWeekly(s: GameState, now: number): MResult<Challenge> {
  if (!weeklyUnlocked(s)) return mfail(`通關第 ${W.minStage} 關後開放周天試煉`);
  weeklyRoll(s, now);
  if (s.weekly.eq <= 0) s.weekly.eq = Math.max(W.minStage, s.maxCleared);
  s.weekly.tries++;
  const wk = s.weekly.week;
  const rule = weeklyRule(wk);
  const title = `周天試煉・${rule.name}`;
  return mok({
    setup: { waves: waves(s.weekly.eq, rule), limit: W.limit, bgId: "tower", label: title, bossPhases: true, rules: rule.rules, bonus: rule.bonus, allyMods: rule.allyMods },
    title,
    onEnd: (won, battle) => {
      const score = scoreOf(won, battle);
      const w = s.weekly;
      // the week turned during the fight: that week is archived, and the score must not count for the new rule
      if (w.week !== wk) return { won: false, neutral: true, title: `${rule.name}　跨週`, lines: [`本次 ${score} 分，但挑戰途中已進入新的一週，這一場不計分。`] };
      const before = w.best;
      w.best = Math.max(w.best, score); w.top = Math.max(w.top, w.best);
      const reached = won ? `全部 ${W.waves} 波通關，剩 ${Math.max(0, Math.floor(W.limit - (battle?.t ?? W.limit)))} 秒` : `打到第 ${Math.min(W.waves, (battle?.wave ?? 0) + 1)} 波`;
      const lines = [`本次 ${score} 分（${reached}）`, score > before ? `刷新本週最佳（原 ${before} 分）` : `本週最佳 ${w.best} 分`];
      const ready = weeklyReady(s, now).length;
      if (ready) lines.push(`有 ${ready} 階獎勵可領取（回到「周天試煉」頁）`);
      return { won, neutral: !won, title: `${rule.name}　${score} 分`, lines };
    },
  });
}

export type WkResult = { ok: true; lines: string[] } | { ok: false; msg: string };
export function claimWeeklyTier(s: GameState, now: number, i: number): WkResult {
  weeklyRoll(s, now);
  if (!Number.isInteger(i) || i < 0 || i >= W.tiers.length) return { ok: false, msg: "沒有這個獎勵" };
  if (s.weekly.claimed.includes(i)) return { ok: false, msg: "本週已領取" };
  if (s.weekly.best < (W.tiers[i] as { score: number }).score) return { ok: false, msg: "分數還不夠" };
  s.weekly.claimed.push(i);
  const r = weeklyTierReward(s, i);
  s.dew += r.dew; s.ticket += r.ticket; s.gold += r.gold;
  return { ok: true, lines: [`第 ${i + 1} 階：仙露 +${fmtNum(r.dew)}${r.ticket ? `　天命符 +${r.ticket}` : ""}　靈石 +${fmtNum(r.gold)}`] };
}
export function claimWeeklyAll(s: GameState, now: number): WkResult {
  const lines: string[] = [];
  for (const i of weeklyReady(s, now)) { const r = claimWeeklyTier(s, now, i); if (r.ok) lines.push(...r.lines); }
  return lines.length ? { ok: true, lines: [`領取周天試煉 ${lines.length} 階`, ...lines] } : { ok: false, msg: "沒有可領的周天試煉獎勵" };
}
