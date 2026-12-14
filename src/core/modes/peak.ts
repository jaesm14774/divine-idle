// 巔峰論劍 — 3v3 best-of-three team-ordering arena (田忌賽馬) with opponent personas and pre-battle mind games (save v11).
// Features strong/mid/weak squad ordering, counter-baiting, and hidden slot information (see docs/GAME_DESIGN.md).
// Opponents are simulated locally and are not real players.
import { fmtNum } from "../fmt";
import type { BattleSetup, FoeSpec } from "../battle";
import { HEROES, heroById, skillById } from "../data";
import { heroStats, teamPower } from "../formulas";
import { createState } from "../game";
import { Rng } from "../rng";
import { teamFx } from "../strategy";
import type { GameState } from "../types";
import { mfail, mok, type Challenge, type MResult } from "./common";
import { autoFillSquads, squadHeroes, squadPower } from "./war";

export type PeakPersona = "orthodox" | "trickster" | "proud";
export const PEAK_PERSONA: Record<PeakPersona, { name: string; desc: string }> = {
  orthodox: { name: "正兵", desc: "照實排兵布陣，不會臨陣換序。" },
  trickster: { name: "詭道", desc: "開戰前有一半機率把第 1、2 隊互換！" },
  proud: { name: "驕兵", desc: "最強的主力隊永遠放在第 1 隊。" },
};

export const PEAK = {
  unlock: 30,
  perDay: 3,
  scoutsPerDay: 2,
  limit: 60,
  k: 30,
  winJade: 20, winTicket: 1, winDew: 60,
  loseJade: 5, loseDew: 20,
  tiers: [
    { at: 0, name: "論劍新秀" },
    { at: 1000, name: "三才劍客" },
    { at: 1150, name: "破陣宗師" },
    { at: 1320, name: "無雙劍聖" },
    { at: 1500, name: "巔峰至尊" },
  ],
} as const;

export interface PeakFoeTeam { heroes: string[]; factor: number; power: number }
export interface PeakOpponent {
  idx: number;
  name: string;
  persona: PeakPersona;
  /** three teams in their displayed order (3rd team's heroes are hidden until scouted) */
  teams: [PeakFoeTeam, PeakFoeTeam, PeakFoeTeam];
  totalPower: number;
  scouted: boolean;
}
export interface PeakRun {
  seed: number;
  foe: PeakOpponent;
  /** player's chosen order of their 3 squads (indices into s.war.squads, e.g. [2, 0, 1]) */
  myOrder: [number, number, number];
  /** opponent's actual order after persona check (e.g. trickster may swap [1, 0, 2]) */
  foeOrder: [number, number, number];
  swapped: boolean;
  round: number; // 0, 1, 2
  myWins: number;
  foeWins: number;
  results: (boolean | null)[];
}

const SUR = ["劍", "雲", "霜", "墨", "玄", "赤", "紫", "青", "雷", "風"];
const NAM = ["無痕", "破軍", "驚塵", "斷嶽", "歸一", "長歌", "聽雨", "凌霄", "問道", "孤峰"];
const TIT = ["劍尊", "散人", "道君", "真人", "上仙"];

export const peakUnlocked = (s: GameState) => s.maxCleared >= PEAK.unlock;
export const peakLeft = (s: GameState) => Math.max(0, PEAK.perDay - s.peak.used);
export const peakScoutsLeft = (s: GameState) => Math.max(0, PEAK.scoutsPerDay - s.peak.scouted);
export const peakTier = (rating: number) => [...PEAK.tiers].reverse().find((t) => rating >= t.at) ?? PEAK.tiers[0];

function avgMySquadPower(s: GameState): number {
  if (s.war.squads.every((sq) => sq.filter(Boolean).length === 0)) autoFillSquads(s);
  const ps = [0, 1, 2].map((i) => squadPower(s, i));
  const sum = ps.reduce((a, b) => a + b, 0);
  return Math.max(100, Math.floor(sum / 3));
}

/** 4 opponents for the current (day, refresh, rating band), each with strong / mid / weak teams (田忌賽馬) */
export function peakOpponents(s: GameState): PeakOpponent[] {
  const avgP = avgMySquadPower(s);
  const rng = new Rng((s.peak.day * 131 + s.peak.refresh * 4099 + Math.floor(s.peak.rating / 60) * 17) >>> 0);
  const personas: PeakPersona[] = ["orthodox", "trickster", "proud", "trickster"];
  const bands = [0.95, 1.05, 1.15, 1.25];
  const out: PeakOpponent[] = [];
  for (let i = 0; i < 4; i++) {
    const persona = personas[i]!;
    const base = bands[i]!;
    // Strong / mid / weak spread: 1.35x, 1.0x, 0.7x of base — so 田忌賽馬 beats a stronger opponent!
    const spreads = persona === "proud"
      ? [base * 1.38, base * 1.0, base * 0.68]
      : rng.shuffle([base * 1.35, base * 1.0, base * 0.7]);
    const pool = rng.shuffle([...HEROES]);
    const mkTeam = (k: number): PeakFoeTeam => {
      const heroes = pool.slice(k * 5, k * 5 + 5).map((h) => h.id);
      const factor = +(spreads[k]!).toFixed(2);
      return { heroes, factor, power: Math.floor(avgP * factor) };
    };
    const teams: [PeakFoeTeam, PeakFoeTeam, PeakFoeTeam] = [mkTeam(0), mkTeam(1), mkTeam(2)];
    const name = `${rng.pick(SUR)}${rng.pick(NAM)}${rng.pick(TIT)}`;
    out.push({ idx: i, name, persona, teams, totalPower: teams.reduce((a, t) => a + t.power, 0), scouted: false });
  }
  return out;
}

export function getPeakRun(s: GameState): PeakRun | null {
  const r = s.peak.run as unknown as PeakRun | null;
  if (!r || !r.foe || !Array.isArray(r.myOrder) || r.myOrder.length !== 3) return null;
  return r;
}

/** start a best-of-three preparation against opponent `idx` (spends 1 daily entry) */
export function startPeakMatch(s: GameState, idx: number, rng: Rng): MResult<PeakRun> {
  if (!peakUnlocked(s)) return mfail(`通關第 ${PEAK.unlock} 關後開放巔峰論劍`);
  if (getPeakRun(s)) return mfail("已有進行中的巔峰對決");
  if (peakLeft(s) <= 0) return mfail("今日巔峰論劍次數已用完");
  if (s.war.squads.every((sq) => sq.filter(Boolean).length === 0)) autoFillSquads(s);
  const nonEmpty = [0, 1, 2].filter((i) => squadHeroes(s, i).length > 0).length;
  if (nonEmpty < 2) return mfail("至少需要編好 2 支戰隊（可到「三界爭鋒」編隊）");
  const opp = peakOpponents(s)[idx];
  if (!opp) return mfail("沒有這位對手");
  s.peak.used++;
  const seed = rng.nextInt();
  const drng = new Rng(seed);
  const swapped = opp.persona === "trickster" && drng.next() < 0.5;
  const foeOrder: [number, number, number] = swapped ? [1, 0, 2] : [0, 1, 2];
  const run: PeakRun = {
    seed, foe: opp, myOrder: [0, 1, 2], foeOrder, swapped,
    round: 0, myWins: 0, foeWins: 0, results: [null, null, null],
  };
  s.peak.run = run as unknown as Record<string, unknown>;
  return mok(run);
}

export function scoutPeakRun(s: GameState): MResult<string> {
  const run = getPeakRun(s);
  if (!run) return mfail("沒有進行中的對決");
  if (run.foe.scouted) return mfail("已偵查過這位對手");
  if (peakScoutsLeft(s) <= 0) return mfail("今日斥候次數已用完");
  s.peak.scouted++;
  run.foe.scouted = true;
  return mok(run.swapped ? "斥候回報：已揭露第 3 隊，且對手暗中互換了第 1、2 隊！" : "斥候回報：已揭露第 3 隊陣容，對手未換序。");
}

export function swapPeakOrder(s: GameState, a: number, b: number): MResult<null> {
  const run = getPeakRun(s);
  if (!run) return mfail("沒有進行中的對決");
  if (run.round > 0) return mfail("開戰後無法再調整隊伍順序");
  if (a < 0 || a > 2 || b < 0 || b > 2 || a === b) return mfail("無效的隊伍位置");
  const t = run.myOrder[a]!;
  run.myOrder[a] = run.myOrder[b]!;
  run.myOrder[b] = t;
  return mok(null);
}

export function refreshPeakOpponents(s: GameState): MResult<null> {
  if (s.peak.refresh >= 5) return mfail("今日免費刷新已用完");
  s.peak.refresh++;
  return mok(null);
}

function buildPeakFoeSpecs(s: GameState, team: PeakFoeTeam): FoeSpec[] {
  const teamIds = s.team.filter((x): x is string => !!x);
  const lv = Math.max(1, Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.level ?? 1), 0) / Math.max(1, teamIds.length)));
  const rank = Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.rank ?? 0), 0) / Math.max(1, teamIds.length));
  const syn = createState(1, 0);
  syn.heroes = {}; syn.team = [null, null, null, null, null];
  team.heroes.forEach((id, k) => { syn.heroes[id] = { level: lv, star: 0, rank, shards: 0 }; syn.team[k] = id; });
  syn.daily.day = 4;
  const k = Math.max(1, team.power) / Math.max(1, teamPower(syn));
  return team.heroes.map((id) => {
    const d = heroById.get(id)!;
    const sk = skillById.get(d.active);
    const st = heroStats(syn, id);
    return {
      defId: id, name: d.name, faction: d.faction, arch: "hero", role: d.role, img: "heroes",
      stats: { ...st, hp: Math.max(1, Math.floor(st.hp * k)), atk: Math.max(1, Math.floor(st.atk * k)), def: Math.max(1, Math.floor(st.def * k)) },
      skill: sk ? { def: sk, mult: 1 } : null,
    };
  });
}

/** prepare the next round of the best-of-three as a playable Challenge */
export function preparePeakRound(s: GameState): MResult<Challenge> {
  const run = getPeakRun(s);
  if (!run) return mfail("沒有進行中的巔峰對決");
  if (run.myWins >= 2 || run.foeWins >= 2 || run.round >= 3) return mfail("對決已分出勝負");
  const r = run.round;
  const mySqIdx = run.myOrder[r]!;
  const myIds = squadHeroes(s, mySqIdx);
  const foeTeam = run.foe.teams[run.foeOrder[r]!]!;

  // If player left this squad empty, auto-concede this round cleanly
  if (!myIds.length) {
    const res = finishRound(s, run, false);
    return mfail(res.lines.join("；"));
  }

  const title = `巔峰論劍・第 ${r + 1} 局（第 ${mySqIdx + 1} 戰隊 vs ${run.foe.name}）`;
  const setup: BattleSetup = {
    waves: [buildPeakFoeSpecs(s, foeTeam)],
    limit: PEAK.limit, bgId: "peak", label: title,
    team: [...myIds, null, null, null, null, null].slice(0, 5),
    foeFx: teamFx(foeTeam.heroes),
    seed: (run.seed ^ (r + 1) * 0x9e3779b9) >>> 0,
  };
  return mok({
    setup, title,
    onEnd: (won) => finishRound(s, run, won),
  });
}

function finishRound(s: GameState, run: PeakRun, won: boolean) {
  run.results[run.round] = won;
  if (won) run.myWins++; else run.foeWins++;
  run.round++;

  const lines: string[] = [
    `第 ${run.round} 局${won ? "獲勝" : "落敗"}（目前比分 ${run.myWins} : ${run.foeWins}）`,
  ];
  if (run.round === 1 && run.swapped && !run.foe.scouted) {
    lines.push("對手施展「詭道」，暗中互換了第 1、2 隊的出場順序！");
  }

  if (run.myWins >= 2 || run.foeWins >= 2 || run.round >= 3) {
    const matchWon = run.myWins >= 2;
    const before = s.peak.rating;
    const delta = matchWon ? PEAK.k : -Math.round(PEAK.k * 0.6);
    s.peak.rating = Math.max(0, before + delta);
    s.peak.best = Math.max(s.peak.best, s.peak.rating);
    if (matchWon) {
      s.peak.wins++;
      s.premium.jade += PEAK.winJade;
      s.ticket += PEAK.winTicket;
      s.dew += PEAK.winDew;
      lines.push(`三戰兩勝獲勝！積分 ${before} → ${s.peak.rating}（+${delta}）`, `仙玉 +${PEAK.winJade}、天命符 +${PEAK.winTicket}、仙露 +${fmtNum(PEAK.winDew)}`);
    } else {
      s.peak.losses++;
      s.premium.jade += PEAK.loseJade;
      s.dew += PEAK.loseDew;
      lines.push(`三戰兩勝惜敗。積分 ${before} → ${s.peak.rating}（${delta}）`, `安慰獎：仙玉 +${PEAK.loseJade}、仙露 +${fmtNum(PEAK.loseDew)}`);
    }
    s.peak.run = null;
    return { won: matchWon, title: matchWon ? `巔峰勝出・${run.foe.name}` : `巔峰惜敗・${run.foe.name}`, lines };
  }
  lines.push("回到「巔峰論劍」進行下一局。");
  return { won, title: `巔峰第 ${run.round} 局${won ? "勝" : "負"}`, lines };
}

export function abandonPeak(s: GameState): MResult<string> {
  const run = getPeakRun(s);
  if (!run) return mfail("沒有進行中的對決");
  s.peak.losses++;
  s.peak.rating = Math.max(0, s.peak.rating - Math.round(PEAK.k * 0.6));
  s.peak.run = null;
  return mok("已放棄本次巔峰對決（算作一敗）");
}
