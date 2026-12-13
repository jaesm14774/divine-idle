// The campaign must be able to hurt: a team's make-up (guard, control, healer) has to matter at the wall.
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { Battle } from "../src/core/battle";
import { HEROES } from "../src/core/data";
import { daoCurve } from "../src/core/formulas";
import { createState, setTeamSlot } from "../src/core/game";
import { Rng } from "../src/core/rng";

function trial(ids: string[], stage: number, lv: number) {
  let wins = 0, hp = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const s = createState(seed, 0); s.maxCleared = s.cleared = stage - 1;
    for (const h of HEROES) s.heroes[h.id] = { level: lv, rank: 3, star: 1 } as never;
    ids.forEach((id, i) => setTeamSlot(s, i, id));
    const b = new Battle(s, stage, new Rng(seed));
    while (b.result === "ongoing" && b.t < 400) b.step(0.1);
    if (b.result === "win") { wins++; hp += b.allies.reduce((a, u) => a + Math.max(0, u.hp), 0) / b.allies.reduce((a, u) => a + u.maxHp, 0); }
  }
  return { wins, hp: wins ? hp / wins : 0 };
}

describe("威脅與節奏", () => {
  it("the first chapter stays gentle; the threat ramps to its full value by stage 45", () => {
    expect(B.campaignAtk(5)).toBe(1);
    expect(B.campaignAtk(10)).toBe(1);
    expect(B.campaignAtk(45)).toBeCloseTo(B.campaignAtkMax);
    expect(B.campaignAtk(200)).toBeCloseTo(B.campaignAtkMax);
    expect(B.campaignTough(30)).toBe(1);
    expect(B.campaignTough(230)).toBeGreaterThan(B.campaignTough(130));
  });

  it("at the wall a balanced team ends healthier than five strikers", { timeout: 30_000 }, () => {
    const strikers = trial(["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"], 61, 70);
    const balanced = trial(["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"], 61, 70);
    expect(balanced.wins).toBeGreaterThanOrEqual(strikers.wins);
    expect(balanced.hp).toBeGreaterThan(strikers.hp + 0.25);
    expect(strikers.hp).toBeLessThan(0.6); // the fight really hurts now (it used to end at 70-100%)
  });

  it("道果 power is linear to 100 and then grows with the square root", () => {
    expect(daoCurve(0)).toBe(0);
    expect(daoCurve(50)).toBeCloseTo(0.5);
    expect(daoCurve(100)).toBeCloseTo(1);
    expect(daoCurve(400)).toBeCloseTo(2);
    expect(daoCurve(14074)).toBeLessThan(13); // was +140x
    expect(daoCurve(1000)).toBeGreaterThan(daoCurve(999));
  });
});

describe("side modes share the campaign's threat", () => {
  it("a mode monster has the campaign's HP and late toughness; 爬塔 keeps bare stats", async () => {
    const { monsterFoe } = await import("../src/core/modes/common");
    const { enemyStats } = await import("../src/core/formulas");
    const { enemyById } = await import("../src/core/data");
    const { B } = await import("../src/core/balance");
    const id = [...enemyById.keys()][0] as string;
    const arch = (enemyById.get(id) as { arch: string }).arch as never;
    const bare = enemyStats(arch, 120);
    const m = monsterFoe(id, 120, 1);
    expect(m.stats.hp).toBe(Math.floor(bare.hp * B.campaignHp * B.campaignTough(120)));
    expect(m.stats.atk).toBe(Math.floor(bare.atk * B.campaignAtk(120) * B.campaignTough(120)));
    expect(monsterFoe(id, 120, 1, false).stats.hp).toBe(bare.hp);
  });
});
