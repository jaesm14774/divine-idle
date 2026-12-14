// 一鍵最佳陣容: pick five owned gods that both hit hard and survive.
// Raw power alone would pick five strikers, and since enemies started to hit back (B.campaignAtk) such a team
// ends a wall stage at ~15% HP while guard + controller + healer + 2 strikers ends at ~68% (tests/comp_sim.ts).
// So the score is team power (stats, gear, resonance, pairs) times a role-balance factor, found by a quick
// greedy fill and a few rounds of single swaps over the strongest gods of each role. Raw stats can't see what a skill
// is worth (a weak-looking healer may keep everyone alive), so the last step plays the player's next wall stage a few
// times with fixed seeds for each close alternative and keeps the line-up that wins with the most HP left.
// Deterministic (fixed seeds, the state is cloned), about 0.3 s on a full roster.
import { Battle } from "./battle";
import { chapterIndexOf, heroById, isBossStage } from "./data";
import { PROTO, benchAnswerers, protoStage, ruleOf } from "./proto";
import { Rng } from "./rng";
import { DEFAULT_FORMATION, FORMATIONS, arrange, formationById, isUnlocked } from "./formation";
import { teamPower } from "./formulas";
import { challengeNext, teamGear } from "./game";
import { catchUpHero, trainBench } from "./bulk";
import { swapReasons } from "./advisor";
import { FOCUS_POLICIES } from "./types";
import type { FocusPolicy, GameState, Role } from "./types";

type Team = (string | null)[];
const QUOTA: [Role, number][] = [["guard", 1], ["support", 1], ["controller", 1], ["striker", 2]];
const CLASSIC: [Role, number][] = [["guard", 1], ["support", 2], ["controller", 1], ["striker", 1]];
const roleOf = (id: string): Role | undefined => heroById.get(id)?.role;

/** how much the line-up's make-up is worth, only as the greedy fill's starting guess (the fights decide):
 * no guard melts a little faster, two healers deal too little, too few strikers end nothing. A team without a healer is
 * not marked down any more: the playtests showed three area strikers behind a guard often beat guard + healer. */
export function roleFactor(team: Team): number {
  const n: Record<Role, number> = { guard: 0, support: 0, controller: 0, striker: 0 };
  for (const id of team) { const r = id ? roleOf(id) : undefined; if (r) n[r]++; }
  let f = 1;
  f *= n.guard === 0 ? 0.9 : n.guard > 2 ? 0.85 ** (n.guard - 2) : 1;
  f *= n.support <= 1 ? 1 : 0.85 ** (n.support - 1);
  f *= n.controller === 0 ? 0.92 : n.controller > 2 ? 0.9 : 1;
  f *= n.striker === 0 ? 0.6 : n.striker === 1 ? 0.85 : 1;
  return f;
}

/** power of a would-be line-up (stats depend on teammates, so the team is swapped in and back) */
export function teamScore(s: GameState, team: Team): number {
  const keep = s.team, gear = s.equipped;
  s.equipped = teamGear(s, team);
  s.team = team;
  try { return teamPower(s) * roleFactor(team); } finally { s.team = keep; s.equipped = gear; }
}

function soloScore(s: GameState, id: string): number {
  return teamScore(s, [id, null, null, null, null]) / roleFactor([id, null, null, null, null]);
}

/** the best five of the owned gods, seated for the current formation */
export function bestTeam(s: GameState, opts: { sim?: boolean; set?: Setting; stage?: number } = {}): Team {
  const set = opts.set ?? {};
  const stage = opts.stage ?? Math.max(1, s.cleared + 1);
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
  const f = formationById.get(set.formation ?? s.formation) ?? formationById.get(DEFAULT_FORMATION)!;
  const seat = (x: Team) => arrange(x, f, roleOf);
  if (opts.sim !== false && owned.length > 5) {
    // a second start: the classic guard + control + two healers + striker. One swap at a time cannot walk from a
    // no-guard line-up to it, and since supports open the fight (round 11) it often keeps more HP at the wall
    const classic: string[] = [];
    for (const [r, k] of CLASSIC) for (const id of byRole(r).slice(0, k)) classic.push(id);
    // the fielded five is a start too, so a second press starts from the first press's answer and stays there
    const fielded = s.team.filter(Boolean) as string[];
    const key = (t: Team) => (t.filter(Boolean) as string[]).sort().join("|");
    let start = team.map((x) => x), startSc = trialScore(s, seat(start), stage, SIM_SEEDS, set);
    for (const alt of [classic, fielded] as Team[]) {
      if (alt.length !== 5 || key(alt) === key(start)) continue;
      const sc = trialScore(s, seat(alt), stage, SIM_SEEDS, set);
      if (sc > startSc + 0.1) { start = [...alt]; startSc = sc; }
    }
    team = refineBySim(s, start, owned, solo, seat, set, stage);
    // the last word goes to more fights: if today's line-up does better on the wall stage, keep its gods;
    // on a tie (both win every time, or both lose the same way) the one with more power stays, so a stuck player is never left with less
    const cur = s.team.filter(Boolean) as string[];
    if (cur.length === 5 && [...cur].sort().join("|") !== (team.filter(Boolean) as string[]).sort().join("|")) {
      const a = trialScore(s, seat(s.team), stage, CHECK_SEEDS, set), b = trialScore(s, seat(team), stage, CHECK_SEEDS, set);
      if (a > b + 1e-9 || (Math.abs(a - b) <= 1e-9 && teamScore(s, s.team) >= teamScore(s, team))) team = [...s.team];
    }
  }
  return opts.sim === false ? seat(team) : bestSeating(s, seat(team), stage, set);
}

/** 一鍵最佳站位: the role order (arrange) is only a start. Who stands where changed how hard a stage was by up to 2× in playtester B's
 * sims (round 12), and the role order alone was sometimes far off, so seat swaps are tried in fights on the wall stage and kept when they do better. */
export function bestSeating(s: GameState, team: Team, stage = Math.max(1, s.cleared + 1), set: Setting = {}): Team {
  let best = [...team], bestSc = trialScore(s, best, stage, SIM_SEEDS, set);
  for (let round = 0; round < 2; round++) {
    let improved = false;
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
      if (!best[i] && !best[j]) continue;
      const t = [...best]; [t[i], t[j]] = [t[j]!, t[i]!];
      const sc = trialScore(s, t, stage, SIM_SEEDS, set);
      if (sc > bestSc + 0.02) { bestSc = sc; best = t; improved = true; }
    }
    if (!improved) break;
  }
  // five seeds can flatter a swap: playtest A (round 17) got a support on the 陣眼 that then lost the stage below twice.
  // Keep the swapped seats only when they also win on fights the search never saw.
  if (best.join("|") !== team.join("|") && trialScore(s, best, stage, VERIFY_SEEDS, set) <= trialScore(s, team, stage, VERIFY_SEEDS, set)) return [...team];
  return best;
}

/** the 一鍵最佳站位 button: the role order, then seat swaps tried in fights on the next stage */
export function arrangeBest(s: GameState): { ok: true } {
  const f = formationById.get(s.formation) ?? formationById.get(DEFAULT_FORMATION)!;
  s.team = bestSeating(s, arrange(s.team, f, roleOf));
  return { ok: true };
}

const SIM_SEEDS = [11, 23, 37, 41, 53];
/** the final check against the line-up already fielded */
const CHECK_SEEDS = [11, 23, 37, 41, 53, 67, 71, 89];
/** fresh fights for the odds 模擬找打法 shows (none of these seeds is used while searching) */
const VERIFY_SEEDS = [101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157];
/** what to fight with: the formation and the focus, when not the save's own */
export interface Setting { formation?: string; focus?: FocusPolicy }

/** one line-up's fights on one stage: the score (wins first, then HP left and speed; a loss counts how far it got) and the wins */
export function trial(s: GameState, team: Team, stage: number, seeds = SIM_SEEDS, set: Setting = {}): { score: number; wins: number } {
  const c = structuredClone(s) as GameState;
  c.equipped = teamGear(c, team);
  c.team = team;
  if (set.formation) c.formation = set.formation;
  if (set.focus) c.tactic = { ...c.tactic, focus: set.focus };
  let sc = 0, wins = 0;
  for (const seed of seeds) {
    const b = new Battle(c, stage, new Rng(seed));
    b.autoUlt = false; // the live rule (a full 神通 waits ULT.autoDelay for a tap): the advice must hold for a player who never taps
    let guard = 0;
    while (b.result === "ongoing" && guard++ < 6000) b.step(0.1);
    if (b.result === "win") { wins++; sc += 2 + aliveFrac(b.allies) + 0.3 * Math.max(0, 1 - b.t / 120); continue; }
    // a loss scores how far the fight got (waves cleared and the current wave's HP taken), always below any win:
    // a team wiped on the last wave beats one that timed out on the first, and every loss is no longer a tie at 0
    const max = b.enemies.reduce((a, e) => a + e.maxHp, 0);
    const left = b.enemies.reduce((a, e) => a + (e.alive ? Math.max(0, e.hp) : 0), 0);
    const prog = (Math.min(b.wave, b.waves - 1) + (max > 0 ? 1 - left / max : 0)) / Math.max(1, b.waves);
    sc += 1.5 * prog + 0.2 * aliveFrac(b.allies);
  }
  return { score: sc / seeds.length, wins };
}
/** how well a line-up does on the wall stage (see trial) */
export const trialScore = (s: GameState, team: Team, stage: number, seeds = SIM_SEEDS, set: Setting = {}): number => trial(s, team, stage, seeds, set).score;
const aliveFrac = (us: { hp: number; maxHp: number }[]) => us.reduce((a, u) => a + Math.max(0, u.hp), 0) / Math.max(1, us.reduce((a, u) => a + u.maxHp, 0));

function refineBySim(s: GameState, team: Team, owned: string[], solo: Map<string, number>, seat: (t: Team) => Team, set: Setting, stage: number): Team {
  // alternatives: for each seat, every other owned god of the same role, plus the three strongest of every other role.
  // Only the top 4 of a role and the top 1 of the others left the button's pick needing 1.2-2.3x the stats of a full
  // single-swap search (playtest round 16): raw stats hide what a skill is worth, so a weak-looking healer was never tried
  const top = (r: Role, k: number) => owned.filter((id) => roleOf(id) === r).sort((a, b) => solo.get(b)! - solo.get(a)! || a.localeCompare(b)).slice(0, k);
  const roles: Role[] = ["guard", "support", "controller", "striker"];
  let best = team, bestSc = trialScore(s, seat(team), stage, SIM_SEEDS, set);
  for (let round = 0; round < 3; round++) {
    let improved = false;
    for (let i = 0; i < 5; i++) {
      const cur = best[i]; const r = cur ? roleOf(cur) : undefined;
      const alts = new Set<string>([...(r ? top(r, 99) : []), ...roles.filter((x) => x !== r).flatMap((x) => top(x, 3))]);
      for (const id of alts) {
        if (best.includes(id)) continue;
        const t = [...best]; t[i] = id;
        const sc = trialScore(s, seat(t), stage, SIM_SEEDS, set);
        if (sc > bestSc + 0.01) { bestSc = sc; best = t; improved = true; }
      }
    }
    if (!improved) break;
  }
  return best;
}

/** a whole way to fight the wall stage: who, in which formation, aiming at whom, and how often it won in 8 tries */
export interface Plan { stage: number; team: Team; formation: string; focus: FocusPolicy; wins: number; tries: number }
/** 培養後備: a bench god worth raising first (傳功＋煉魂), with the plan that fields it and what the training costs */
export interface Train { id: string; plan: Plan; gold: number; dew: number; level: [number, number]; star: [number, number] }
export interface PlanAdvice { now: Plan; best: Plan; train?: Train }

const PLAN_SEEDS = [11, 23, 37, 41];
/** fresh-seed wins a plan must add over today's set-up before it is offered */
export const PLAN_MARGIN = 2;
/** how much more team power fields new gods while today's set-up already wins every fight */
const STRONGER = 1.05;
const sameGods = (a: Team, b: Team) => [...a.filter(Boolean)].sort().join("|") === [...b.filter(Boolean)].sort().join("|");

/** is a new plan worth the change? Two more wins of 8; or one more and a better score; or, while today's set-up loses some,
 * the same wins but getting clearly further (+0.25 score, about a sixth of a wave more on every try). Never when today's wins all 8. */
export function planBeats(r: { score: number; wins: number }, now: { score: number; wins: number }, tries: number): boolean {
  if (now.wins >= tries) return false;
  if (r.wins >= now.wins + 2) return true;
  if (r.wins === now.wins + 1) return r.score > now.score + 0.1;
  return r.wins === now.wins && r.score > now.score + 0.25;
}

/** 模擬找打法: the best line-up, formation and focus for the wall stage, tried in real fights, next to how today's set-up does.
 * The gods are picked for the save's own formation and focus; those gods and today's gods each try every unlocked formation ×
 * focus (4 fights each); the gods are picked again for the best of those; the two best get their seats swapped pairwise while it
 * helps; and the top few go through 8 more fights against today's set-up. Today's set-up stays unless something is clearly better
 * (planBeats). 0.1–0.6 s on late playtest saves; never called while drawing. */
export function bestPlan(s: GameState): PlanAdvice {
  const forms = FORMATIONS.filter((f) => isUnlocked(s, f)).map((f) => f.id);
  const seatIn = (team: Team, form: string) => arrange(team, formationById.get(form) ?? formationById.get(DEFAULT_FORMATION)!, roleOf);
  const cur: Setting = { formation: s.formation, focus: s.tactic.focus };
  const nowTeam = s.team.filter(Boolean).length ? s.team : bestTeam(s, { sim: false });
  const stage = Math.max(1, s.cleared + 1);
  const nowRun = trial(s, nowTeam, stage, CHECK_SEEDS, cur);
  const now: Plan = { stage, team: [...nowTeam], formation: s.formation, focus: s.tactic.focus, wins: nowRun.wins, tries: CHECK_SEEDS.length };
  if (Object.keys(s.heroes).length === 0) return { now, best: now };
  const gods = bestTeam(s, { stage });
  // every formation × focus, with the picked gods and with today's gods: a better formation for the team already fielded
  // was never tried (playtest round 5: 2/48 → 20/48 on one save, and the answer was 「維持」)
  const godSets: Team[] = [gods];
  if (!sameGods(nowTeam, gods)) godSets.push([...nowTeam]);
  const grid: { team: Team; set: Required<Setting>; sc: number }[] = [];
  for (const g of godSets) for (const formation of forms) for (const focus of FOCUS_POLICIES) {
    const team = seatIn(g, formation);
    grid.push({ team, set: { formation, focus }, sc: trialScore(s, team, stage, PLAN_SEEDS, { formation, focus }) });
  }
  grid.sort((a, b) => b.sc - a.sc);
  const cands: { team: Team; set: Required<Setting> }[] = [{ team: [...nowTeam], set: cur as Required<Setting> }];
  for (const g of grid.slice(0, 4)) cands.push({ team: g.team, set: g.set });
  // the gods may change with the formation and focus: pick again for the best of the grid
  const top = grid[0]!.set;
  if (top.formation !== s.formation || top.focus !== s.tactic.focus) {
    const again = bestTeam(s, { set: top, stage });
    if (!godSets.some((g) => sameGods(again, g))) cands.push({ team: seatIn(again, top.formation), set: top });
  }
  // who stands where: the role rule seats every formation the same way, and 自由陣 keeps the list order. Swap pairs of seats on
  // the two best so far while it helps (one save went 0/48 → 15/48 with the same five gods, only reseated)
  for (const g of grid.slice(0, 2)) {
    let team = g.team, sc = g.sc;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
        if (!team[i] && !team[j]) continue;
        const t2 = [...team]; [t2[i], t2[j]] = [t2[j]!, t2[i]!];
        const sc2 = trialScore(s, t2, stage, PLAN_SEEDS, g.set);
        if (sc2 > sc + 0.02) { team = t2; sc = sc2; moved = true; }
      }
      if (!moved) break;
    }
    if (team !== g.team) cands.push({ team, set: g.set });
  }
  // today's set-up stays unless a plan is clearly better (planBeats): a press that reshuffles a team for a few HP points,
  // or one that still loses every fight but a little later, only teaches the player that the button is random
  let best = now, bestSc = -Infinity;
  for (const c of cands.slice(1)) {
    const r = trial(s, c.team, stage, CHECK_SEEDS, c.set);
    if (planBeats(r, nowRun, CHECK_SEEDS.length) && r.score > bestSc) { bestSc = r.score; best = { stage, team: c.team, formation: c.set.formation, focus: c.set.focus, wins: r.wins, tries: CHECK_SEEDS.length }; }
  }
  // today's set-up already wins every time: the only change worth making is fielding clearly stronger gods (a caught-up SSR) in the
  // same formation and focus, as long as they win every time too. Without this a raised SSR never got on the team while the starters
  // still won the next stage (playtest round 6)
  // (picked on power: when every fight is won, the fights cannot tell two line-ups apart)
  const strong = best === now && nowRun.wins >= CHECK_SEEDS.length ? bestTeam(s, { sim: false }) : null;
  if (strong && !sameGods(strong, nowTeam)) {
    const team = seatIn(strong, s.formation);
    const r = trial(s, team, stage, CHECK_SEEDS, cur);
    if (r.wins >= CHECK_SEEDS.length && teamScore(s, team) > teamScore(s, nowTeam) * STRONGER) best = { stage, team, formation: s.formation, focus: s.tactic.focus, wins: r.wins, tries: CHECK_SEEDS.length };
  }
  // the winner's seats were tuned under one focus: try the other focuses on the same seats too, or a second press could still
  // find 「戰術改為…」 on top of the first one's plan (seen on a test save after a balance change: 0 → 7/8, then 7 → 8/8)
  if (best !== now) {
    const w = best;
    for (const focus of FOCUS_POLICIES) {
      if (focus === w.focus) continue;
      const r = trial(s, w.team, stage, CHECK_SEEDS, { formation: w.formation, focus });
      if (planBeats(r, nowRun, CHECK_SEEDS.length) && r.score > bestSc) { bestSc = r.score; best = { ...w, focus, wins: r.wins }; }
    }
  }
  // the odds shown come from fights the search never saw: picking the best of many on the same 8 seeds overstates them
  // (playtest round 6: 「8/8」 that won 23 of 40 fresh fights). A plan that does worse than today's on those fights is dropped,
  const fresh = (p: Plan) => trial(s, p.team, stage, VERIFY_SEEDS, { formation: p.formation, focus: p.focus }).wins;
  const nowFresh: Plan = { ...now, wins: fresh(now), tries: VERIFY_SEEDS.length };
  if (best === now) return { now: nowFresh, best: nowFresh };
  const bestFresh: Plan = { ...best, wins: fresh(best), tries: VERIFY_SEEDS.length };
  // and one that wins no more of them than today's is dropped too: on a hard wall the search kept swapping formations
  // back and forth on 0/12 → 0/12 (seventh playtest), which only teaches the player that the button is random
  // (the exception is fielding stronger gods when today's already wins every time: the fights cannot tell those apart)
  const stronger = nowFresh.wins >= VERIFY_SEEDS.length && bestFresh.wins >= nowFresh.wins;
  // one more win of 12 is within the noise of a fresh draw: the eighth playtest saw 61 line-up swaps in 3 days, most of them
  // swapping back a minute later, so a plan has to win at least PLAN_MARGIN more (a 0/12 wall still takes any 2/12 plan)
  return bestFresh.wins >= nowFresh.wins + PLAN_MARGIN || stronger ? { now: nowFresh, best: bestFresh } : { now: nowFresh, best: nowFresh };
}

/** when the best set-up of today's gods still loses some fights: raise each of the few strongest
 *  bench gods on a copy (trainBench), search again, and keep the one whose plan fields that god and wins the most fresh fights (at least 2 more than the best plan without it).
 *  Eighth playtest: walls of 0/12 for days with 15 Lv1 SSRs on the bench, which 傳功＋煉魂 took to 11–12/12. About 1–2 s. */
export function benchPlan(s: GameState, advice: PlanAdvice, max = 3): Train | null {
  const n = advice.now, bar = Math.max(n.wins, advice.best.wins) + 2;
  if (bar > n.tries) return null;
  const inTeam = new Set(s.team.filter(Boolean));
  const worst = Math.min(...[...inTeam].map((id) => soloScore(s, id as string)));
  const rule = ruleOf(n.stage ?? s.cleared + 1), fitsRule = new Set(rule ? benchAnswerers(s as any, rule) : []);
  const cands: { id: string; c: GameState; sc: number }[] = [];
  for (const id of Object.keys(s.heroes)) {
    if (inTeam.has(id) || !heroById.has(id)) continue;
    const c = structuredClone(s);
    if (!trainBench(c, id).ok) continue;
    const sc = soloScore(c, id);
    // 對策章: a god that answers the stage rule is always tried first, whatever its solo score (both playtesters: the
    // 3.9k-gold 妲己 fix that won 12/12 was filtered out, and the card said to spend 542k on levels instead)
    if (rule && fitsRule.has(id)) cands.push({ id, c, sc: sc + 1e12 });
    else if (sc > worst) cands.push({ id, c, sc });
  }
  cands.sort((a, b) => b.sc - a.sc || a.id.localeCompare(b.id));
  let best: Train | null = null;
  for (const { id, c } of cands.slice(0, max)) {
    const p = bestPlan(c).best;
    if (!p.team.includes(id) || p.wins < bar) continue;
    if (best && (p.wins < best.plan.wins || (p.wins === best.plan.wins && s.gold - c.gold >= best.gold))) continue;
    best = { id, plan: p, gold: s.gold - c.gold, dew: s.dew - c.dew, level: [s.heroes[id]!.level, c.heroes[id]!.level], star: [s.heroes[id]!.star, c.heroes[id]!.star] };
  }
  return best;
}

export const FOCUS_NAME: Record<FocusPolicy, string> = { front: "前排優先", back: "後排優先", weak: "殘血優先", threat: "威脅優先" };

/** what a plan changes, in words: "換上 X，陣法改為八卦陣，戰術改為威脅優先" */
/** does fielding this line-up move any gear (see teamGear)? */
const gearMoves = (s: GameState, team: Team): boolean => JSON.stringify(teamGear(s, team)) !== JSON.stringify(s.equipped);

export function planChanges(s: GameState, p: Plan): string[] {
  const name = (id: string) => heroById.get(id)?.name ?? id;
  const now = new Set(s.team.filter(Boolean)), next = new Set(p.team.filter(Boolean));
  const add = [...next].filter((id) => !now.has(id)) as string[], out = [...now].filter((id) => !next.has(id)) as string[];
  const lines: string[] = [];
  const why = add.length ? swapReasons(p.stage, add, out, p.team.filter(Boolean) as string[]) : [];
  if (add.length) lines.push(`換上 ${add.map(name).join("、")}${out.length ? `、換下 ${out.map(name).join("、")}` : ""}${why.length ? `（${why.join("；")}）` : ""}`);
  if (p.formation !== s.formation) lines.push(`陣法改為${formationById.get(p.formation)?.name ?? p.formation}`);
  if (p.focus !== s.tactic.focus) lines.push(`戰術改為${FOCUS_NAME[p.focus]}`);
  if (!lines.length && p.team.join("|") !== s.team.join("|")) lines.push("重排站位");
  if (gearMoves(s, p.team)) lines.push("法器改給上陣神明");
  return lines;
}

/** field a plan found by bestPlan */
export function applyPlan(s: GameState, p: Plan): { ok: true; msg: string; changed: boolean } {
  const lines = planChanges(s, p);
  if (!lines.length) return { ok: true, msg: "已經是最好的打法", changed: false };
  s.equipped = teamGear(s, p.team);
  s.team = [...p.team];
  if (formationById.has(p.formation) && isUnlocked(s, formationById.get(p.formation)!)) s.formation = p.formation;
  s.tactic = { ...s.tactic, focus: p.focus };
  return { ok: true, msg: lines.join("，"), changed: true };
}

/** 自動找打法 runs again on the same wall only after team 戰力 rose this much */
export const AUTO_PLAN_POWER = 1.03;
/** after a lost wall fight: is an automatic search due? Once per wall, and again after 戰力 +3% (a search on the same team only finds
 *  the same answer). Off when the player turned it off. */
export function autoPlanDue(s: GameState): boolean {
  if (s.autoPlanOff || !s.team.some(Boolean)) return false;
  const a = s.autoPlanAt, wall = s.cleared + 1;
  return !a || a.stage !== wall || teamPower(s) >= a.power * AUTO_PLAN_POWER;
}
/** 自動找打法 (tenth playtest): the wall answer is a line-up, formation and focus that fits that one stage, so players pressed
 *  模擬找打法 about 21 times a day, read 「贏 0 → 11」 and pressed 套用, again and again; a bot that searched by itself after each
 *  wall loss reached 62–82 stages further in 7 days. Runs bestPlan for the wall and applies it when it wins more fresh fights
 *  (bestPlan already asks for PLAN_MARGIN more); when the plan wins half or more, goes straight back to the wall.
 *  0.1–0.6 s of fights: call it outside a frame. */
/** a wall where 自動找打法 only suggests (the stage's rule or its boss is the puzzle the player is meant to solve) */
export const planIsPlayers = (stage: number): boolean => protoStage(stage) || (isBossStage(stage) && PROTO.chapters.includes(chapterIndexOf(stage)));

export function runAutoPlan(s: GameState): { advice: PlanAdvice; applied: boolean; msg: string; retry: boolean } {
  const wall = s.cleared + 1;
  s.autoPlanAt = { stage: wall, power: teamPower(s) };
  const advice = bestPlan(s);
  const { now, best } = advice;
  if (best === now || best.wins <= now.wins || !planChanges(s, best).length) return { advice, applied: false, msg: "", retry: false };
  // 對策章原型 and boss stages: the choice is the player's, so the plan is only offered on the stuck card
  if (planIsPlayers(wall)) return { advice, applied: false, msg: "", retry: false };
  // a plan that may still lose the wall must keep farming the stage before it: live round 18, a swap for wall 84 (贏 1 → 5)
  // then lost the farm fights at 83, 82, 81 and 80 in a row, stepping the idle team back four stages
  if (best.wins < VERIFY_SEEDS.length - 2 && s.cleared >= 1) {
    const farm = (p: Plan) => trial(s, p.team, s.cleared, VERIFY_SEEDS, { formation: p.formation, focus: p.focus }).wins;
    if (farm(best) < Math.min(farm(now), VERIFY_SEEDS.length - 2)) return { advice, applied: false, msg: "", retry: false };
  }
  const r = applyPlan(s, best);
  const retry = best.wins * 2 >= best.tries;
  if (retry) challengeNext(s);
  return { advice, applied: r.changed, msg: `${r.msg}（模擬 ${best.tries} 場：贏 ${now.wins} → ${best.wins}）`, retry };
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

/** field the best gods for today's formation and focus, nothing else (the summon prompt's 「換上」, which names who comes in) */
export function applyBestGods(s: GameState): { ok: true; msg: string; changed: boolean } | { ok: false; msg: string } {
  if (!Object.keys(s.heroes).length) return { ok: false, msg: "還沒有神明" };
  const c = previewBestTeam(s);
  const name = (id: string) => heroById.get(id)?.name ?? id;
  const same = c.team.join("|") === s.team.join("|") && !gearMoves(s, c.team);
  s.equipped = teamGear(s, c.team);
  s.team = c.team;
  if (same) return { ok: true, msg: "已經是最佳陣容", changed: false };
  if (!c.added.length) return { ok: true, msg: "人選不變，已重排站位", changed: true };
  return { ok: true, msg: `換上 ${c.added.map(name).join("、")}${c.removed.length ? `，換下 ${c.removed.map(name).join("、")}` : ""}`, changed: true };
}

/** 最佳陣容 for the gods only, but only when the team's power goes up: after 傳功 the fresh SSR used to be fielded
 *  even when it made the team weaker (seventh playtest). Returns whether anything changed. */
export function applyBestGodsIfStronger(s: GameState): { changed: boolean; msg: string } {
  const before = teamPower(s);
  const c = structuredClone(s);
  const r = applyBestGods(c);
  if (!r.ok || !r.changed || teamPower(c) <= before || !fightsBetter(s, c.team)) return { changed: false, msg: "還不夠強，先不換上場" };
  s.team = c.team; s.equipped = c.equipped;
  return { changed: true, msg: r.msg };
}

/** a line-up does at least as well as the fielded one in real fights at the next stage (ninth playtest: the power score put
 *  雷神・索爾 in and took a 10/12 wall to 0/12); `strict` asks for clearly better */
export function fightsBetter(s: GameState, team: Team, strict = false): boolean {
  const stage = s.cleared + 1;
  const a = trial(s, s.team, stage, SIM_SEEDS), b = trial(s, team, stage, SIM_SEEDS);
  return strict ? b.wins > a.wins || (b.wins === a.wins && b.score > a.score + 0.05) : b.score >= a.score;
}

/** 傳功 on a copy, then the seat (if any) where the god does best in real fights at the next stage, when that beats the
 *  line-up now: the line-up to field, or null (ninth playtest: the power score said 「贏不過」 for 孫悟空, who took a 0/24 wall to 7/24) */
export function catchUpSeat(s: GameState, id: string): Team | null {
  const c = structuredClone(s);
  if (!catchUpHero(c, id).ok && !(c.heroes[id] && c.heroes[id]!.level > 1)) return null;
  if (c.team.includes(id)) return null;
  const stage = c.cleared + 1;
  const base = trial(c, c.team, stage, CHECK_SEEDS);
  let best: { team: Team; wins: number; score: number } | null = null;
  const slots = c.team.map((x, i) => [x, i] as const);
  const empty = slots.find(([x]) => !x);
  for (const [x, i] of empty ? [empty] : slots) {
    const t = [...c.team]; t[i] = id;
    const r = trial(c, t, stage, CHECK_SEEDS);
    if (!best || r.score > best.score) best = { team: t, ...r };
  }
  if (!best) return null;
  return best.wins > base.wins || (best.wins === base.wins && best.score > base.score + 0.05) ? best.team : null;
}

/** 傳功 then a real-fight check, on a copy: true when the god would really take a seat */
export function catchUpFields(s: GameState, id: string): boolean {
  return catchUpSeat(s, id) !== null;
}

/** 一鍵最佳陣容: the gods, the formation and the focus that do best at the wall stage in real fights; the message names every change */
export function applyBestTeam(s: GameState): { ok: true; msg: string; changed: boolean } | { ok: false; msg: string } {
  if (!Object.keys(s.heroes).length) return { ok: false, msg: "還沒有神明" };
  // search again from the plan it just found until it settles, so a second press never changes the team again (with 站位 the
  // seats themselves change which gods look best, and one pass could stop half-way)
  const before = { team: [...s.team], formation: s.formation, focus: s.tactic.focus };
  let plan = bestPlan(s).best;
  for (let i = 0; i < 2; i++) {
    const r = applyPlan(s, plan);
    if (!r.changed) break;
    const next = bestPlan(s).best;
    if (next.team.join() === plan.team.join() && next.formation === plan.formation && next.focus === plan.focus) break;
    plan = next;
  }
  s.team = before.team; s.formation = before.formation; s.tactic.focus = before.focus;
  const r = applyPlan(s, plan);
  return r.changed ? r : { ok: true, msg: "已經是最佳陣容", changed: false };
}
