// 一鍵最佳陣容 must field a team that survives the wall, not just the five biggest numbers.
import { describe, expect, it } from "vitest";
import { applyBestTeam, applyPlan, bestPlan, bestTeam, newHeroForTeam, planBeats, planChanges, roleFactor, trial, trialScore } from "../src/core/autoteam";
import { HEROES, heroById } from "../src/core/data";
import { createState, teamGear } from "../src/core/game";
import { GEAR } from "../src/core/data";
import { teamScore } from "../src/core/autoteam";

function full(stage: number, lv: number) {
  const s = createState(1, 0); s.maxCleared = s.cleared = stage - 1;
  for (const h of HEROES) s.heroes[h.id] = { level: lv, rank: 3, star: 1, shards: 0 };
  return s;
}

describe("一鍵最佳陣容", () => {
  it("role balance (only the greedy start): no guard or two healers are marked down, no healer is not", () => {
    const bal = roleFactor(["h_athena", "h_guanyin", "h_laojun", "h_nezha", "h_zeus"]);
    expect(bal).toBe(1);
    expect(roleFactor(["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"])).toBeLessThan(bal);
    expect(roleFactor(["h_athena", "h_guanyin", "h_yaochi", "h_nezha", "h_zeus"])).toBeLessThan(bal);
  });

  it("at a wall the pick does at least as well as the hand-built guard + control + healer team", { timeout: 60_000 }, () => {
    const s = full(61, 70);
    const pick = bestTeam(s);
    expect(new Set(pick.filter(Boolean)).size).toBe(5);
    const hand = trialScore(s, ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"], 61);
    const five = trialScore(s, ["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"], 61);
    const mine = trialScore(s, pick, 61);
    // wins first; the HP-left / speed tiebreak may differ a little (with the live 神通 rule the pick wins as often but ends ~0.05 lower;
    // since silence also breaks charges, 雅典娜 in the hand team saves a little more HP and the gap is ~0.11)
    expect(trial(s, pick, 61).wins).toBeGreaterThanOrEqual(trial(s, ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"], 61).wins);
    expect(mine).toBeGreaterThanOrEqual(hand - 0.15);
    expect(mine).toBeGreaterThan(five);
  });

  it("leaves a fresh Lv1 god out, and never trades the fielded team for one that does worse at the wall", { timeout: 60_000 }, () => {
    const s = full(61, 70);
    s.heroes.h_zeus = { level: 1, rank: 0, star: 1, shards: 0 };
    expect(bestTeam(s)).not.toContain("h_zeus");
    s.team = bestTeam(s);
    const before = trialScore(s, s.team, 61, [11, 23, 37, 41, 53, 67, 71, 89]);
    const after = trialScore(s, bestTeam(s), 61, [11, 23, 37, 41, 53, 67, 71, 89]);
    expect(after).toBeGreaterThanOrEqual(before - 1e-9);
  });

  it("is deterministic and leaves the rest of the state alone", { timeout: 60_000 }, () => {
    const s = full(31, 40);
    const snap = JSON.stringify({ ...s, team: null });
    const a = bestTeam(s), b = bestTeam(s);
    expect(a).toEqual(b);
    expect(JSON.stringify({ ...s, team: null })).toBe(snap);
  });

  it("applies and says who came in; a second press changes nothing", { timeout: 60_000 }, () => {
    const s = createState(2, 0); s.maxCleared = s.cleared = 20;
    for (const id of ["h_yunjie", "h_athena", "h_guanyin", "h_laojun", "h_nezha", "h_zeus", "h_danlu"]) s.heroes[id] = { level: 30, rank: 1, star: 0, shards: 0 };
    s.team = ["h_yunjie", "h_danlu", null, null, null];
    const r = applyBestTeam(s);
    expect(r.ok && r.msg).toMatch(/換上/);
    expect(s.team.filter(Boolean)).toHaveLength(5);
    const again = applyBestTeam(s);
    expect(again.ok && again.msg).toBe("已經是最佳陣容");
  });

  it("offers a newly summoned god only when the best team would field them", { timeout: 60_000 }, () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 15;
    for (const id of ["h_yunjie", "h_lingui", "h_danlu", "h_banruo", "h_panguan"]) s.heroes[id] = { level: 25, rank: 0, star: 0, shards: 0 };
    s.team = ["h_yunjie", "h_lingui", "h_danlu", "h_banruo", "h_panguan"];
    s.heroes.h_nezha = { level: 25, rank: 0, star: 0, shards: 0 };
    expect(newHeroForTeam(s, ["h_nezha"])).toBe("h_nezha");
    expect(heroById.get("h_nezha")?.role).toBe("striker");
    expect(newHeroForTeam(s, [])).toBeNull();
  });

  it("a loss scores how far it got, never as much as a win", { timeout: 60_000 }, () => {
    const s = full(121, 40);
    const team = bestTeam(s, { sim: false });
    const r = trial(s, team, 121, [11, 23]);
    expect(r.wins).toBe(0);
    expect(r.score).toBeGreaterThan(0);
    expect(r.score).toBeLessThan(2);
  });

  it("模擬找打法 tries formations and focus too, and never offers a plan that wins less", { timeout: 60_000 }, () => {
    const s = full(81, 80);
    s.team = ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"];
    s.formation = "free"; s.tactic.focus = "front";
    const p = bestPlan(s);
    expect(p.best.wins).toBeGreaterThanOrEqual(p.now.wins);
    // the odds shown come from 12 fights the search never used, not from the 8 it picked on
    expect(p.best.tries).toBe(12);
    const fresh = trial(s, p.best.team, 81, [101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157], { formation: p.best.formation, focus: p.best.focus });
    expect(fresh.wins).toBe(p.best.wins);
    const said = planChanges(s, p.best);
    const r = applyPlan(s, p.best);
    expect(r.changed).toBe(said.length > 0);
    expect(s.formation).toBe(p.best.formation);
    expect(s.tactic.focus).toBe(p.best.focus);
    // applied: asking again finds nothing better
    expect(planChanges(s, bestPlan(s).best)).toEqual([]);
  });

  it("模擬找打法 keeps today's set-up unless a plan is clearly better (no flipping between near-ties)", () => {
    expect(planBeats({ wins: 8, score: 3.2 }, { wins: 8, score: 2.9 }, 8)).toBe(false); // all won already
    expect(planBeats({ wins: 5, score: 2.0 }, { wins: 4, score: 1.95 }, 8)).toBe(false); // one more win, same score: noise
    expect(planBeats({ wins: 5, score: 2.2 }, { wins: 4, score: 1.95 }, 8)).toBe(true);
    expect(planBeats({ wins: 6, score: 1.9 }, { wins: 4, score: 1.95 }, 8)).toBe(true);
    expect(planBeats({ wins: 0, score: 1.1 }, { wins: 0, score: 1.0 }, 8)).toBe(false); // loses all, a little further
    expect(planBeats({ wins: 0, score: 1.3 }, { wins: 0, score: 1.0 }, 8)).toBe(true);
    expect(planBeats({ wins: 3, score: 9 }, { wins: 4, score: 1 }, 8)).toBe(false); // never fewer wins
  });

  it("only offers formations the player has unlocked", { timeout: 60_000 }, () => {
    const s = full(12, 12);
    const p = bestPlan(s);
    expect(["free", "arrow"]).toContain(p.best.formation);
  });
});

describe("after a rebirth", () => {
  it("模擬找打法 aims at this life's wall, not the all-time record", () => {
    const s = full(40, 30);
    s.maxCleared = 194; s.cleared = 39;
    s.team = ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"];
    expect(bestPlan(s).now.stage).toBe(40);
  });
});

describe("gear moves with the line-up (playtest round 6: a raised SSR wore nothing, so it never beat a geared R god)", () => {
  function geared() {
    const s = full(40, 60);
    s.team = ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"];
    let uid = 1;
    for (const id of s.team) for (const slot of GEAR.slots) {
      const g = { uid: uid++, set: GEAR.sets[0]!.id, slot, tier: 4, level: 30 };
      s.gear.push(g); (s.equipped[id!] ??= {})[slot] = g.uid;
    }
    return s;
  }
  it("a god who leaves hands its gear to the one who comes in; the others keep theirs", () => {
    const s = geared();
    const next = ["h_athena", "h_nezha", "h_wukong", "h_laojun", "h_guanyin"];
    const eq = teamGear(s, next);
    expect(eq.h_wukong).toEqual(s.equipped.h_zeus);
    expect(Object.keys(eq.h_zeus ?? {})).toEqual([]);
    expect(eq.h_athena).toEqual(s.equipped.h_athena);
    // rated with that gear: swapping a geared god for an equal ungeared one costs nothing on paper
    const plain = teamScore(s, next);
    expect(plain).toBeGreaterThan(teamScore(s, s.team) * 0.9);
  });
  it("applying a plan moves the gear too", () => {
    const s = geared();
    const p = { stage: 40, team: ["h_athena", "h_nezha", "h_wukong", "h_laojun", "h_guanyin"], formation: s.formation, focus: s.tactic.focus, wins: 8, tries: 8 };
    const zeus = { ...s.equipped.h_zeus };
    expect(planChanges(s, p).join("，")).toContain("法器改給上陣神明");
    applyPlan(s, p);
    expect(s.equipped.h_wukong).toEqual(zeus);
  });
});

