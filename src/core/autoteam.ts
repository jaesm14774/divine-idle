// 一鍵最佳陣容: pick five owned gods that both hit hard and survive.
// Raw power alone would pick five strikers, and since enemies started to hit back (B.campaignAtk) such a team
// ends a wall stage at ~15% HP while guard + controller + healer + 2 strikers ends at ~68% (tests/comp_sim.ts).
// So the score is team power (stats, gear, resonance, pairs) times a role-balance factor, found by a quick
// greedy fill and a few rounds of single swaps over the strongest gods of each role. Raw stats can't see what a skill
// is worth (a weak-looking healer may keep everyone alive), so the last step plays the player's next wall stage a few
// times with fixed seeds for each close alternative and keeps the line-up that wins with the most HP left.
// Deterministic (fixed seeds, the state is cloned), about 0.3 s on a full roster.
import { Battle } from "./battle";
import { heroById } from "./data";
import { Rng } from "./rng";
import { DEFAULT_FORMATION, arrange, formationById } from "./formation";
import { teamPower } from "./formulas";
import type { GameState, Role } from "./types";

type Team = (string | null)[];
const QUOTA: [Role, number][] = [["guard", 1], ["support", 1], ["controller", 1], ["striker", 2]];
const roleOf = (id: string): Role | undefined => heroById.get(id)?.role;

/** how much the line-up's make-up is worth: a team without a guard or a healer melts, two healers deal too little */
export function roleFactor(team: Team): number {
  const n: Record<Role, number> = { guard: 0, support: 0, controller: 0, striker: 0 };
  for (const id of team) { const r = id ? roleOf(id) : undefined; if (r) n[r]++; }
  let f = 1;
  f *= n.guard === 0 ? 0.75 : n.guard > 2 ? 0.85 ** (n.guard - 2) : 1;
  f *= n.support === 0 ? 0.8 : n.support === 1 ? 1 : 0.85 ** (n.support - 1);
  f *= n.controller === 0 ? 0.92 : n.controller > 2 ? 0.9 : 1;
  f *= n.striker === 0 ? 0.6 : n.striker === 1 ? 0.85 : 1;
  return f;
}

/** power of a would-be line-up (stats depend on teammates, so the team is swapped in and back) */
export function teamScore(s: GameState, team: Team): number {
  const keep = s.team;
  s.team = team;
  try { return teamPower(s) * roleFactor(team); } finally { s.team = keep; }
}

function soloScore(s: GameState, id: string): number {
  const keep = s.team;
  s.team = [id, null, null, null, null];
  try { return teamPower(s); } finally { s.team = keep; }
}

/** the best five of the owned gods, seated for the current formation */
export function bestTeam(s: GameState, opts: { sim?: boolean } = {}): Team {
  const all = Object.keys(s.heroes).filter((id) => heroById.has(id));
  // a god far below the team's level (a fresh SSR at Lv1) only looks good on paper or on a lucky seed: leave it out until it is raised
  const lv = (id: string) => s.heroes[id]?.level ?? 1;
  const top5 = all.map(lv).sort((a, b) => b - a).slice(0, 5);
  const floor = 0.6 * top5.reduce((a, b) => a + b, 0) / Math.max(1, top5.length);
  const fit = all.filter((id) => lv(id) >= floor);
  const owned = fit.length >= 5 ? fit : all;
  const solo = new Map(owned.map((id) => [id, soloScore(s, id)]));
  const byRole = (r: Role) => owned.filter((id) => roleOf(id) === r).sort((a, b) => solo.get(b)! - solo.get(a)! || a.localeCompare(b));
  // the candidates: the top few of each role, so a strong pair or resonance partner can still be tried
  const pool = [...new Set((["guard", "support", "controller", "striker"] as Role[]).flatMap((r) => byRole(r).slice(0, r === "striker" ? 6 : 3)))];
  const pick: string[] = [];
  for (const [r, k] of QUOTA) for (const id of byRole(r).slice(0, k)) pick.push(id);
  for (const id of [...owned].sort((a, b) => solo.get(b)! - solo.get(a)!)) if (pick.length < 5 && !pick.includes(id)) pick.push(id);
  let team: Team = [...pick, ...Array(5 - pick.length).fill(null)].slice(0, 5);
  let best = teamScore(s, team);
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (let i = 0; i < 5; i++) {
      for (const id of pool) {
        if (team.includes(id)) continue;
        const t = [...team]; t[i] = id;
        const sc = teamScore(s, t);
        if (sc > best * 1.001) { best = sc; team = t; improved = true; }
      }
    }
    if (!improved) break;
  }
  const f = formationById.get(s.formation) ?? formationById.get(DEFAULT_FORMATION)!;
  const seat = (x: Team) => arrange(x, f, roleOf);
  if (opts.sim !== false && owned.length > 5) {
    team = refineBySim(s, team.map((x) => x), owned, solo, seat);
    // the last word goes to more fights: if today's line-up does at least as well on the wall stage, keep its gods
    const cur = s.team.filter(Boolean) as string[];
    if (cur.length === 5 && [...cur].sort().join("|") !== (team.filter(Boolean) as string[]).sort().join("|")) {
      const stage = Math.max(1, s.maxCleared + 1);
      if (trialScore(s, seat(s.team), stage, CHECK_SEEDS) >= trialScore(s, seat(team), stage, CHECK_SEEDS)) team = [...s.team];
    }
  }
  return seat(team);
}

const SIM_SEEDS = [11, 23, 37];
/** the final check against the line-up already fielded */
const CHECK_SEEDS = [11, 23, 37, 41, 53, 67, 71, 89];
/** how well a line-up does on the wall stage: wins first, then HP left, then speed */
export function trialScore(s: GameState, team: Team, stage: number, seeds = SIM_SEEDS): number {
  const c = structuredClone(s) as GameState;
  c.team = team;
  let sc = 0;
  for (const seed of seeds) {
    const b = new Battle(c, stage, new Rng(seed));
    let guard = 0;
    while (b.result === "ongoing" && guard++ < 6000) b.step(0.1);
    if (b.result !== "win") { sc += 0.3 * aliveFrac(b.allies); continue; }
    sc += 2 + aliveFrac(b.allies) + 0.3 * Math.max(0, 1 - b.t / 120);
  }
  return sc / seeds.length;
}
const aliveFrac = (us: { hp: number; maxHp: number }[]) => us.reduce((a, u) => a + Math.max(0, u.hp), 0) / Math.max(1, us.reduce((a, u) => a + u.maxHp, 0));

function refineBySim(s: GameState, team: Team, owned: string[], solo: Map<string, number>, seat: (t: Team) => Team): Team {
  const stage = Math.max(1, s.maxCleared + 1);
  // alternatives: for each seat, the strongest other gods of the same role, plus the best of every other role
  const top = (r: Role, k: number) => owned.filter((id) => roleOf(id) === r).sort((a, b) => solo.get(b)! - solo.get(a)! || a.localeCompare(b)).slice(0, k);
  const roles: Role[] = ["guard", "support", "controller", "striker"];
  let best = team, bestSc = trialScore(s, seat(team), stage);
  for (let round = 0; round < 2; round++) {
    let improved = false;
    for (let i = 0; i < 5; i++) {
      const cur = best[i]; const r = cur ? roleOf(cur) : undefined;
      const alts = new Set<string>([...(r ? top(r, 4) : []), ...roles.filter((x) => x !== r).flatMap((x) => top(x, 1))]);
      for (const id of alts) {
        if (best.includes(id)) continue;
        const t = [...best]; t[i] = id;
        const sc = trialScore(s, seat(t), stage);
        if (sc > bestSc + 0.01) { bestSc = sc; best = t; improved = true; }
      }
    }
    if (!improved) break;
  }
  return best;
}

export interface TeamChange { team: Team; added: string[]; removed: string[]; before: number; after: number }

/** what 一鍵最佳陣容 would do, without doing it */
export function previewBestTeam(s: GameState): TeamChange {
  const team = bestTeam(s);
  const now = new Set(s.team.filter(Boolean)), next = new Set(team.filter(Boolean));
  return {
    team,
    added: [...next].filter((id) => !now.has(id)) as string[],
    removed: [...now].filter((id) => !next.has(id)) as string[],
    before: Math.floor(teamScore(s, s.team)), after: Math.floor(teamScore(s, team)),
  };
}

/** a god just summoned that the best line-up would field (for the "換上新神明" prompt), or null */
export function newHeroForTeam(s: GameState, newIds: string[]): string | null {
  if (!newIds.length) return null;
  const c = previewBestTeam(s);
  return c.added.find((id) => newIds.includes(id)) ?? null;
}

/** 一鍵最佳陣容: field the best line-up; the message names who came in and who left */
export function applyBestTeam(s: GameState): { ok: true; msg: string; changed: boolean } | { ok: false; msg: string } {
  if (!Object.keys(s.heroes).length) return { ok: false, msg: "還沒有神明" };
  const c = previewBestTeam(s);
  const name = (id: string) => heroById.get(id)?.name ?? id;
  const same = c.team.join("|") === s.team.join("|");
  s.team = c.team;
  if (same) return { ok: true, msg: "已經是最佳陣容", changed: false };
  if (!c.added.length) return { ok: true, msg: "人選不變，已重排站位", changed: true };
  return { ok: true, msg: `換上 ${c.added.map(name).join("、")}${c.removed.length ? `，換下 ${c.removed.map(name).join("、")}` : ""}`, changed: true };
}
