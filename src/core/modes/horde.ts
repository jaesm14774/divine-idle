// 魔潮無盡 (Endless Demon Tide) — segmented push-your-luck roguelike wave survival (unlocks at stage 12).
// Fight 3-wave segments (every 3rd wave is a chapter boss). After each segment:
//   - Pick 1 of 3 tactical Horde Perks (戰術印記) that stack for the rest of the run
//   - Decide whether to cash out (見好就收) for 100% accumulated loot OR push deeper for escalating multipliers!
// Losing a segment still pays 60% consolation loot so pushing deeper feels thrilling, never punishing.
import { B } from "../balance";
import type { FoeSpec, RunBonus } from "../battle";
import { CHAPTERS } from "../data";
import { fmtNum } from "../fmt";
import { incomeMult } from "../formulas";
import type { Mods } from "../formation";
import { dayKey } from "../game";
import { Rng } from "../rng";
import type { GameState, HordeRun, HordeState } from "../types";
import { mfail, mok, monsterFoe, type Challenge, type MResult } from "./common";

export const HORDE = {
  unlock: 12,
  daily: 2,
  wavesPerSegment: 3,
  segmentLimit: 90,
  baseScale: 0.78,
  segStep: 0.14, // each segment scales foe strength +14%
  lossShare: 0.6,
} as const;

export interface HordePerk {
  id: string;
  name: string;
  rarity: "common" | "rare" | "epic";
  desc: string;
  mods?: Mods;
  bonus?: RunBonus;
  /** immediate HP heal fraction (+ optional revive fraction for fallen heroes) */
  heal?: number;
  revive?: number;
}

export const HORDE_PERKS: HordePerk[] = [
  { id: "hp_atk", name: "天兵鋒銳", rarity: "common", desc: "全隊攻擊 +18%", mods: { atk_pct: 0.18 } },
  { id: "hp_spd", name: "疾雷神行", rarity: "common", desc: "全隊速度 +16%、暴擊 +8%", mods: { spd_pct: 0.16, crit: 0.08 } },
  { id: "hp_wall", name: "護陣金光", rarity: "common", desc: "每波開場全隊獲得 15% 生命護盾", bonus: { waveShield: 0.15 } },
  { id: "hp_ls", name: "血戰長歌", rarity: "common", desc: "全隊吸血 +8%、防禦 +20%", mods: { lifesteal: 0.08, def_pct: 0.2 } },
  { id: "hp_mend", name: "靈泉甘露", rarity: "common", desc: "立刻回復全隊 35% 生命並提升治療 +25%", mods: { heal_pct: 0.25 }, heal: 0.35 },
  { id: "hp_burn", name: "業火燎原", rarity: "rare", desc: "主動技命中的敵人灼燒 4 秒（0.4× 攻擊）", bonus: { skillBurn: 0.4 } },
  { id: "hp_kill", name: "越戰越勇", rarity: "rare", desc: "每擊殺 1 名敵人，全隊回復 6% 生命", bonus: { killHeal: 0.06 } },
  { id: "hp_exec", name: "斬妖除魔", rarity: "rare", desc: "對低於 30% 生命的敵人傷害 +50%", bonus: { execute: 0.5 } },
  { id: "hp_ultg", name: "天命奔湧", rarity: "rare", desc: "神通充能 +50%，每節開場神通值 +40", bonus: { ultGain: 0.5, ultStart: 40 } },
  { id: "hp_crit", name: "破天絕斬", rarity: "rare", desc: "暴擊率 +15%、暴擊傷害 +45%", mods: { crit: 0.15, crit_dmg: 0.45 } },
  { id: "hp_revive", name: "九轉還魂", rarity: "epic", desc: "立刻復活所有陣亡隊友（50% 血）並全隊回血 30%", heal: 0.3, revive: 0.5 },
  { id: "hp_fury", name: "背水狂瀾", rarity: "epic", desc: "生命低於 50% 時傷害 +60%，攻擊 +20%", mods: { atk_pct: 0.2 }, bonus: { lowHpDmg: 0.6 } },
  { id: "hp_ultp", name: "諸天神威", rarity: "epic", desc: "神通威力 +60%，每節開場神通全滿", bonus: { ultPower: 0.6, ultStart: 100 } },
  { id: "hp_titan", name: "太古金身", rarity: "epic", desc: "全隊生命 +35%、傷害 +22%、反彈 +15%", mods: { hp_pct: 0.35, dmg_pct: 0.22, reflect: 0.15 } },
];

export const hordePerkById = new Map(HORDE_PERKS.map((p) => [p.id, p]));

export function defaultHorde(now: number): HordeState {
  return { day: dayKey(now), used: 0, bestWaves: 0, totalRuns: 0, run: null };
}

export function normalizeHorde(raw: unknown, now: number): HordeState {
  const base = defaultHorde(now);
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const today = dayKey(now);
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n))) : d;
  };
  let run: HordeRun | null = null;
  if (r.run && typeof r.run === "object") {
    const rr = r.run as Record<string, unknown>;
    const team = Array.isArray(rr.team) ? rr.team.slice(0, 5).map((x) => (typeof x === "string" ? x : null)) : [];
    const hp: Record<string, number> = {};
    if (rr.hp && typeof rr.hp === "object") {
      for (const [k, v] of Object.entries(rr.hp as Record<string, unknown>)) {
        const n = Number(v);
        if (Number.isFinite(n)) hp[k] = Math.min(1, Math.max(0, n));
      }
    }
    const perks = Array.isArray(rr.perks) ? rr.perks.filter((x): x is string => typeof x === "string" && hordePerkById.has(x)).slice(0, 30) : [];
    const pendingPerks = Array.isArray(rr.pendingPerks)
      ? rr.pendingPerks.filter((x): x is string => typeof x === "string" && hordePerkById.has(x)).slice(0, 3)
      : null;
    if (team.some(Boolean)) {
      run = {
        seed: int(rr.seed, 1, 2 ** 31 - 1, 1),
        team,
        stageEq: int(rr.stageEq, 8, 1e6, 12),
        wavesCleared: int(rr.wavesCleared, 0, 300, 0),
        segment: int(rr.segment, 1, 100, 1),
        hp,
        perks,
        pendingPerks: pendingPerks && pendingPerks.length ? pendingPerks : null,
        started: rr.started === true,
      };
    }
  }
  return {
    day: int(r.day, 0, today, today),
    used: int(r.used, 0, HORDE.daily + 5, 0),
    bestWaves: int(r.bestWaves, 0, 500, 0),
    totalRuns: int(r.totalRuns, 0, 1e6, 0),
    run,
  };
}

export function ensureHorde(s: GameState, now: number): HordeState {
  if (!s.horde) s.horde = defaultHorde(now);
  const d = dayKey(now);
  if (d > s.horde.day) { s.horde.day = d; s.horde.used = 0; }
  return s.horde;
}

export const hordeUnlocked = (s: GameState) => s.maxCleared >= HORDE.unlock;
export const hordeEntriesLeft = (s: GameState, now: number) => Math.max(0, HORDE.daily - ensureHorde(s, now).used);

export function hordeBuild(run: HordeRun): { mods: Mods; bonus: RunBonus } {
  const mods: Mods = {};
  const bonus: RunBonus = {};
  for (const id of run.perks) {
    const p = hordePerkById.get(id);
    if (!p) continue;
    for (const [k, v] of Object.entries(p.mods ?? {})) (mods as Record<string, number>)[k] = ((mods as Record<string, number>)[k] ?? 0) + (v as number);
    for (const [k, v] of Object.entries(p.bonus ?? {})) {
      const key = k as keyof RunBonus;
      bonus[key] = key === "ultStart" ? Math.min(100, (bonus[key] ?? 0) + (v as number)) : (bonus[key] ?? 0) + (v as number);
    }
  }
  if (bonus.ultGain) bonus.ultGain = 1 + bonus.ultGain;
  return { mods, bonus };
}

export function hordeRewardFor(s: GameState, wavesCleared: number, stageEq: number, lost = false): { gold: number; dew: number; ticket: number; tokens: number; keys: number } {
  if (wavesCleared <= 0) return { gold: 0, dew: 0, ticket: 0, tokens: 0, keys: 0 };
  const mult = lost ? HORDE.lossShare : 1;
  const inc = incomeMult(s);
  const segs = Math.floor(wavesCleared / HORDE.wavesPerSegment);
  // Escalating push-your-luck reward curve: deeper segments pay faster!
  const riskBonus = 1 + segs * 0.18;
  const gold = Math.floor(B.goldPerKill(stageEq) * wavesCleared * 32 * riskBonus * inc.gold * mult);
  const dew = Math.max(5, Math.floor((8 + stageEq * 0.45) * wavesCleared * riskBonus * inc.dew * mult));
  const ticket = Math.floor((segs >= 2 ? 1 : 0) + Math.floor(segs / 2) * mult);
  const tokens = Math.max(10, Math.floor(wavesCleared * 12 * riskBonus * mult));
  const keys = Math.max(segs >= 1 ? 1 : 0, Math.floor(segs * mult));
  return { gold, dew, ticket, tokens, keys };
}

export function startHorde(s: GameState, now: number, rng: Rng): MResult<HordeRun> {
  if (!hordeUnlocked(s)) return mfail(`通關第 ${HORDE.unlock} 關後開放魔潮無盡`);
  const hs = ensureHorde(s, now);
  if (hs.run) return mfail("已有進行中的魔潮戰役");
  if (hordeEntriesLeft(s, now) <= 0) return mfail("今日魔潮次數已用完");
  const team = s.team.filter((x): x is string => !!x && !!s.heroes[x]);
  if (!team.length) return mfail("隊伍沒有神明");
  hs.used++;
  hs.totalRuns++;
  const hp: Record<string, number> = {};
  for (const id of team) hp[id] = 1;
  const run: HordeRun = {
    seed: Math.max(1, Math.floor(rng.next() * 2 ** 30)),
    team: [...s.team],
    stageEq: Math.max(HORDE.unlock, Math.round(s.maxCleared * 0.85)),
    wavesCleared: 0,
    segment: 1,
    hp,
    perks: [],
    pendingPerks: null,
  };
  hs.run = run;
  return mok(run);
}

function segmentWaves(run: HordeRun): FoeSpec[][] {
  const seg = run.segment;
  const ch = CHAPTERS[(seg - 1) % CHAPTERS.length]!;
  const k = HORDE.baseScale + (seg - 1) * HORDE.segStep;
  const a = ch.enemies[0]!, b = ch.enemies[1] ?? a, c = ch.enemies[2] ?? b;
  const w1 = [a, a, b, c].map((id) => monsterFoe(id, run.stageEq, k * 0.92));
  const w2 = [a, b, b, c].map((id) => monsterFoe(id, run.stageEq, k * 1.0));
  const w3 = [monsterFoe(ch.boss, run.stageEq, k * 1.05), monsterFoe(a, run.stageEq, k * 0.85), monsterFoe(c, run.stageEq, k * 0.85)];
  return [w1, w2, w3];
}

function rollPerks(run: HordeRun): string[] {
  const r = new Rng((run.seed ^ Math.imul(run.segment, 48271) ^ (run.perks.length * 97)) >>> 0);
  const pool = [...HORDE_PERKS];
  const out: string[] = [];
  while (out.length < 3 && pool.length) {
    const p = r.pick(pool);
    pool.splice(pool.indexOf(p), 1);
    out.push(p.id);
  }
  return out;
}

export function prepareHordeSegment(s: GameState, now: number): MResult<Challenge> {
  const hs = ensureHorde(s, now);
  const run = hs.run;
  if (!run) return mfail("請先開啟魔潮無盡");
  if (run.pendingPerks) return mfail("請先選擇一項魔潮戰術印記");
  if (!Object.values(run.hp).some((v) => v > 0)) return mfail("全隊已陣亡，請結算本次戰役");
  run.started = true;
  const { mods, bonus } = hordeBuild(run);
  const seg = run.segment;
  const title = `魔潮無盡・第 ${seg} 節（第 ${(seg - 1) * 3 + 1}–${seg * 3} 波）`;
  return mok({
    setup: {
      waves: segmentWaves(run),
      limit: HORDE.segmentLimit,
      bgId: "c5",
      label: title,
      bossPhases: seg >= 2,
      allyHp: { ...run.hp },
      allyMods: mods,
      bonus,
      team: run.team,
      seed: (run.seed ^ Math.imul(seg, 131071)) >>> 0,
    },
    title,
    onEnd: (won, battle) => {
      run.started = false;
      if (battle) {
        for (const a of battle.allies) run.hp[a.defId] = a.alive ? Math.max(0.01, a.hp / a.maxHp) : 0;
      }
      if (won) {
        run.wavesCleared += HORDE.wavesPerSegment;
        hs.bestWaves = Math.max(hs.bestWaves, run.wavesCleared);
        if (s.events) s.events.stats.hordeWaves += HORDE.wavesPerSegment;
        run.segment++;
        run.pendingPerks = rollPerks(run);
        const cur = hordeRewardFor(s, run.wavesCleared, run.stageEq, false);
        return {
          won: true,
          title: `魔潮第 ${seg} 節突破！（累計 ${run.wavesCleared} 波）`,
          lines: [
            `已累計獎勵：靈石 ${fmtNum(cur.gold)}、仙露 ${fmtNum(cur.dew)}${cur.ticket ? `、天命符 ${cur.ticket}` : ""}、盛典靈幣 ${cur.tokens}、靈鑰 ${cur.keys}`,
            "回到「魔潮無盡」選擇 1 項戰術印記，再決定見好就收或深入下一節！",
          ],
        };
      }
      const partial = Math.min(HORDE.wavesPerSegment - 1, battle?.wave ?? 0);
      run.wavesCleared += partial;
      hs.bestWaves = Math.max(hs.bestWaves, run.wavesCleared);
      if (s.events && partial > 0) s.events.stats.hordeWaves += partial;
      const rw = payHorde(s, run, true);
      hs.run = null;
      return {
        won: false,
        neutral: true,
        title: `魔潮止步於第 ${run.wavesCleared + 1} 波`,
        lines: rw.length ? [`帶回 60% 戰利品：${rw.join("、")}`] : ["未能突破首波，整頓陣容後再來挑戰！"],
      };
    },
  });
}

export function pickHordePerk(s: GameState, now: number, perkId: string): MResult<string> {
  const hs = ensureHorde(s, now);
  const run = hs.run;
  if (!run || !run.pendingPerks) return mfail("目前沒有待選印記");
  if (!run.pendingPerks.includes(perkId)) return mfail("無效的印記");
  const p = hordePerkById.get(perkId)!;
  run.perks.push(perkId);
  run.pendingPerks = null;
  if (p.heal || p.revive) {
    for (const id of Object.keys(run.hp)) {
      const v = run.hp[id] ?? 0;
      if (v <= 0 && p.revive) run.hp[id] = p.revive;
      else if (v > 0 && p.heal) run.hp[id] = Math.min(1, v + p.heal);
    }
  }
  return mok(`獲得魔潮印記「${p.name}」：${p.desc}`);
}

function payHorde(s: GameState, run: HordeRun, lost: boolean): string[] {
  const r = hordeRewardFor(s, run.wavesCleared, run.stageEq, lost);
  const lines: string[] = [];
  if (r.gold > 0) { s.gold += r.gold; lines.push(`靈石 +${fmtNum(r.gold)}`); }
  if (r.dew > 0) { s.dew += r.dew; lines.push(`仙露 +${fmtNum(r.dew)}`); }
  if (r.ticket > 0) { s.ticket += r.ticket; lines.push(`天命符 +${r.ticket}`); }
  if (r.tokens > 0 && s.events) { s.events.tokens += r.tokens; lines.push(`盛典靈幣 +${r.tokens}`); }
  if (r.keys > 0 && s.events) { s.events.keys += r.keys; lines.push(`寶庫靈鑰 +${r.keys}`); }
  return lines;
}

export function cashOutHorde(s: GameState, now: number): MResult<string[]> {
  const hs = ensureHorde(s, now);
  const run = hs.run;
  if (!run) return mfail("沒有進行中的魔潮戰役");
  const lines = payHorde(s, run, false);
  const waves = run.wavesCleared;
  hs.run = null;
  return mok(lines.length ? [`見好就收（突破 ${waves} 波）！獲得：`, ...lines] : ["已結束本次魔潮戰役（未突破波次，無獎勵）"]);
}
