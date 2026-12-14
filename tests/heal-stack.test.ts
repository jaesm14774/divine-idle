import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { HEROES } from "../src/core/data";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { arrange, formationById, DEFAULT_FORMATION } from "../src/core/formation";
import { bestSeating, trialScore } from "../src/core/autoteam";

// round 12 (playtester B): four heal-all supports stacked were best almost everywhere
const G = ["h_guanyin", "h_mazu", "h_amaterasu", "h_laojun", "h_tongtian"];
function setup() {
  const s = createState(1, 0); s.maxCleared = s.cleared = 40;
  for (const h of HEROES) s.heroes[h.id] = { level: 40, rank: 3, star: 3, shards: 0 };
  s.team = [...G];
  const b = new Battle(s, 41, new Rng(7));
  return { s, b: b as any };
}
const heal = (coef: number) => ({ type: "heal", target: "ally_all", coef });

describe("群療疊加 and 不死庇護", () => {
  it("a second healer's group heal on the same god within the window heals less", () => {
    const { b } = setup();
    const [a1, a2, , , tgt] = b.allies;
    const run = (second: any, gap = 0) => {
      tgt.hp = 1; tgt.groupHeal = undefined;
      b.applyEffect(a1, heal(0.5), 1, new Map());
      const mid = tgt.hp; tgt.hp = 1;
      b.t += gap;
      b.applyEffect(second, heal(0.5), 1, new Map());
      return { first: mid - 1, second: tgt.hp - 1 };
    };
    const other = run(a2);
    const later = run(a2, B.groupHealWindow + 0.1);
    // same caster casting twice is not stacking
    const self = run(a1);
    expect(other.second).toBeLessThan(later.second * 0.6);
    expect(self.second).toBeGreaterThan(other.second);
  });

  it("不死庇護 saves a god once a fight, then goes to another god", () => {
    const { b } = setup();
    const [caster, x, y] = b.allies;
    for (const u of b.allies) u.hp = u.maxHp;
    x.hp = 1;
    b.applyEffect(caster, { type: "revive", target: "ally_lowhp", hpPct: 0.5, dur: 12 }, 1, new Map());
    expect(x.revive).toBeTruthy();
    b.kill(x);
    expect(x.alive).toBe(true);
    expect(x.saved).toBe(true);
    x.hp = 1;
    b.applyEffect(caster, { type: "revive", target: "ally_lowhp", hpPct: 0.5, dur: 12 }, 1, new Map());
    expect(x.revive.used).toBe(true); // not given again
    expect(b.allies.filter((u: any) => u !== x && u.revive).length).toBe(1);
    void y;
  });
});

describe("一鍵最佳站位", () => {
  it("never seats worse than the role order on the next stage", () => {
    const s = createState(1, 0); s.maxCleared = s.cleared = 60;
    for (const h of HEROES) s.heroes[h.id] = { level: 45, rank: 3, star: 3, shards: 0 };
    s.formation = DEFAULT_FORMATION;
    const f = formationById.get(s.formation)!;
    const base = arrange([...G], f, (id) => HEROES.find((h) => h.id === id)?.role);
    const best = bestSeating(s, base, 61);
    expect([...best].sort()).toEqual([...base].sort());
    expect(trialScore(s, best, 61)).toBeGreaterThanOrEqual(trialScore(s, base, 61));
  });
});
