// 競技場 — asynchronous arena (3 tickets/day against opponent defence teams).
// Single-player build: opponents are generated locally from a seed and are not real players.
// Their strength scales from the player's own team power by tier band factors.
import { fmtNum } from "../fmt";
import { BLESS_FACTIONS } from "../blessing";
import { B } from "../balance";
import type { FoeSpec } from "../battle";
import { HEROES, heroById, skillById } from "../data";
import { heroStats, teamPower } from "../formulas";
import { createState } from "../game";
import type { Rng } from "../rng";
import { Rng as RngClass } from "../rng";
import type { GameState } from "../types";
import { mfail, mok, type Challenge, type MResult } from "./common";
import { track } from "./daily";

const SURNAME = ["玄", "赤", "青", "白", "墨", "紫", "金", "雲", "霜", "雷", "幽", "羽"];
const GIVEN = ["無咎", "驚鴻", "歸塵", "斷水", "拂曉", "孤燈", "流火", "鎮嶽", "望舒", "寒潭", "擎天", "踏月", "聽雪", "燃犀"];
const TITLE = ["道人", "散仙", "行者", "劍客", "法師", "護法"];

export interface ArenaFoe { id: number; name: string; heroes: string[]; factor: number; power: number; stats: Record<string, ReturnType<typeof heroStats>> }

/** how much stronger every foe gets at this rating (see B.arena.ladderAt) */
export const arenaLadder = (rating: number) => {
  const A = B.arena;
  return Math.max(A.ladderMin, Math.pow(A.ladderMult, (rating - A.ladderAt) / A.ladderStep));
};

export const tierOf = (rating: number) => {
  let t = B.arena.tiers[0] as (typeof B.arena.tiers)[number];
  for (const x of B.arena.tiers) if (rating >= x.at) t = x;
  return t;
};
/** today's tickets: the daily three plus any carried over from earlier days */
export const ticketsMax = (s: GameState) => B.arena.ticketsPerDay + (s.arena.carry ?? 0);
export const ticketsLeft = (s: GameState) => Math.max(0, ticketsMax(s) - s.arena.used);

/** five opponents, deterministic for (day, refresh count, rating tier) */
export function arenaFoes(s: GameState): ArenaFoe[] {
  const my = Math.max(1, teamPower(s));
  const rng = new RngClass((s.arena.day * 97 + s.arena.refresh * 7919 + Math.floor(s.arena.rating / 50)) >>> 0);
  const teamIds = s.team.filter((x): x is string => !!x);
  const lv = Math.max(1, Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.level ?? 1), 0) / Math.max(1, teamIds.length)));
  const rank = Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.rank ?? 0), 0) / Math.max(1, teamIds.length));
  const lad = arenaLadder(s.arena.rating);
  const out: ArenaFoe[] = [];
  for (let i = 0; i < 5; i++) {
    const pool = [...HEROES];
    const picks: string[] = [];
    for (let k = 0; k < 5; k++) picks.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!.id);
    const syn = createState(1, 0);
    syn.heroes = {}; syn.team = [null, null, null, null, null];
    picks.forEach((id, k) => { syn.heroes[id] = { level: lv, star: 0, rank, shards: 0 }; syn.team[k] = id; });
    // opponents are not blessed: pin the synthetic state to a day whose blessed faction is not in this team (else createState's day 0 would always favour 天界)
    const used = new Set(picks.map((id) => HEROES.find((h) => h.id === id)?.faction));
    syn.daily.day = Math.max(0, BLESS_FACTIONS.findIndex((f) => !used.has(f)));
    const factor = B.arena.foeStrength[i] as number;
    const base = teamPower(syn);
    const k = (my * factor * lad) / Math.max(1, base);
    const stats: ArenaFoe["stats"] = {};
    for (const id of picks) {
      const st = heroStats(syn, id);
      stats[id] = { ...st, hp: Math.floor(st.hp * k), atk: Math.floor(st.atk * k), def: Math.floor(st.def * k) };
    }
    const name = `${rng.pick(SURNAME)}${rng.pick(GIVEN)}${rng.pick(TITLE)}`;
    out.push({ id: i, name, heroes: picks, factor, power: Math.floor(my * factor * lad), stats });
  }
  return out;
}

/** win chance the rating system assumes; 1.4x power is an even fight (measured with tests/arena_cal.ts) */
export const expectedWin = (factor: number) => 1 / (1 + Math.pow(factor / 1.4, 4));

export function prepareArena(s: GameState, foeIndex: number, rng: Rng): MResult<Challenge> {
  const foes = arenaFoes(s);
  const foe = foes[foeIndex];
  if (!foe) return mfail("沒有這位對手");
  if (ticketsLeft(s) <= 0) return mfail("今日挑戰次數已用完（每日重置）");
  s.arena.used++;
  track(s, "arena");
  const specs: FoeSpec[] = foe.heroes.map((id) => {
    const d = heroById.get(id)!;
    const sk = skillById.get(d.active);
    return { defId: id, name: d.name, faction: d.faction, arch: "hero", role: d.role, stats: foe.stats[id]!, img: "heroes",
      skill: sk ? { def: sk, mult: 1 } : null };
  });
  const title = `競技場・${foe.name}`;
  return mok({
    setup: { waves: [specs], limit: B.arena.limit, bgId: "arena", label: title },
    title,
    onEnd: (won) => {
      const delta = Math.round(B.arena.k * ((won ? 1 : 0) - expectedWin(foe.factor)));
      const before = s.arena.rating;
      s.arena.rating = Math.max(0, before + delta);
      s.arena.best = Math.max(s.arena.best, s.arena.rating);
      if (won) s.arena.wins++; else s.arena.losses++;
      const t = tierOf(s.arena.rating);
      const lines = [`積分 ${before} → ${s.arena.rating}（${delta >= 0 ? "+" : ""}${delta}）`];
      if (won) {
        const dew = Math.floor(t.dew * (0.6 + foe.factor * 0.4));
        s.dew += dew; lines.push(`仙露 +${fmtNum(dew)}`);
      }
      void rng;
      return { won, title: won ? `擊敗 ${foe.name}` : `敗給 ${foe.name}`, lines };
    },
  });
}

/** once per day: a tier chest paid for the current rating tier */
export function claimArenaChest(s: GameState): MResult<string[]> {
  if (s.arena.rewardDay >= s.arena.day) return mfail("今日已領取");
  if (s.arena.wins + s.arena.losses === 0) return mfail("先出戰一次再領取");
  const t = tierOf(s.arena.rating);
  s.arena.rewardDay = s.arena.day;
  s.dew += t.dew * 3; s.ticket += t.ticket;
  return mok([`段位「${t.name}」每日獎勵`, `仙露 +${fmtNum(t.dew * 3)}`, `天命符 +${t.ticket}`]);
}

export function refreshFoes(s: GameState): MResult<null> {
  if (s.arena.refresh >= 5) return mfail("今日刷新次數已用完");
  s.arena.refresh++;
  return mok(null);
}
