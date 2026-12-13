// 一鍵最佳陣容 must field a team that survives the wall, not just the five biggest numbers.
import { describe, expect, it } from "vitest";
import { applyBestTeam, bestTeam, newHeroForTeam, roleFactor, trialScore } from "../src/core/autoteam";
import { HEROES, heroById } from "../src/core/data";
import { createState } from "../src/core/game";

function full(stage: number, lv: number) {
  const s = createState(1, 0); s.maxCleared = s.cleared = stage - 1;
  for (const h of HEROES) s.heroes[h.id] = { level: lv, rank: 3, star: 1, shards: 0 };
  return s;
}

describe("一鍵最佳陣容", () => {
  it("role balance: no guard or no healer is marked down, two healers too", () => {
    const bal = roleFactor(["h_athena", "h_guanyin", "h_laojun", "h_nezha", "h_zeus"]);
    expect(bal).toBe(1);
    expect(roleFactor(["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"])).toBeLessThan(0.7);
    expect(roleFactor(["h_athena", "h_guanyin", "h_yaochi", "h_nezha", "h_zeus"])).toBeLessThan(bal);
  });

  it("at a wall the pick does at least as well as the hand-built guard + control + healer team", { timeout: 60_000 }, () => {
    const s = full(61, 70);
    const pick = bestTeam(s);
    expect(new Set(pick.filter(Boolean)).size).toBe(5);
    const hand = trialScore(s, ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"], 61);
    const five = trialScore(s, ["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"], 61);
    const mine = trialScore(s, pick, 61);
    expect(mine).toBeGreaterThanOrEqual(hand - 0.01);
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
});
