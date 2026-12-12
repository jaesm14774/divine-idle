// 神通 (team ultimate): the gauge fills from the fight, the player's timing scales it, the arena rival has one too.
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { ULT, ULTS, ultOf } from "../src/core/divine";
import { Rng } from "../src/core/rng";
import { gauntlet, team } from "./counter_lib";

const comp = ["h_lingui", "h_yujian", "h_fenyu", "h_fulu", "h_yunjie"];
const setup = () => gauntlet([["e_xiaogui", "e_xiaogui", "e_xiaogui"], ["e_xiaogui", "e_xiaogui", "e_xiaogui", "e_xiaogui"], ["e_xiaogui", "e_xiaogui", "e_xiaogui", "e_xiaogui"]], 30, 60);

/** damage dealt by the hits that belong to the first ult event */
function ultDamage(b: Battle): number {
  const i = b.events.findIndex((e) => e.kind === "ult");
  if (i < 0) return 0;
  let sum = 0;
  for (let j = i + 1; j < b.events.length; j++) {
    const e = b.events[j]!;
    if (e.t !== b.events[i]!.t) break;
    if ((e.kind === "hit" || e.kind === "crit") && e.src === b.events[i]!.src) sum += e.amt ?? 0;
  }
  return sum;
}

describe("神通 team ultimate", () => {
  it("a team uses the ult of its most common faction (ties: earliest seat)", () => {
    expect(ultOf(["xuan", "xuan", "you", "tian", "tian"]).faction).toBe("xuan");
    expect(ultOf(["you", "tian", "you"]).faction).toBe("you");
    expect(ultOf(["fan", "tian"]).faction).toBe("fan");
    for (const u of Object.values(ULTS)) expect(u.effects.length).toBeGreaterThan(0);
  });

  it("the gauge fills from the fight itself and auto-battle fires it", () => {
    const b = new Battle(team(comp, 40), 1, new Rng(3), setup());
    b.runToEnd();
    expect(b.ult).not.toBeNull();
    expect(b.ult!.casts).toBeGreaterThan(0);
    expect(b.events.some((e) => e.kind === "ult" && e.amt === ULT.quality.auto)).toBe(true);
  });

  it("with autoUlt off, a full gauge waits for the player, then fires by itself after the delay", () => {
    const b = new Battle(team(comp, 40), 1, new Rng(3), setup());
    b.autoUlt = false;
    b.ult!.gauge = ULT.max; b.ult!.fullAt = b.t;
    b.step(0.1);
    expect(b.ult!.casts).toBe(0);
    expect(b.ultAutoIn()).toBeGreaterThan(0);
    for (let i = 0; i < 30 && b.ult!.casts === 0; i++) b.step(0.1);
    expect(b.ult!.casts).toBe(1);
    expect(b.t).toBeGreaterThanOrEqual(ULT.autoDelay);
  });

  it("castUlt only works on a full gauge, and the timing quality scales the damage (perfect ≈ ×1.5 of auto)", () => {
    const mk = () => { const b = new Battle(team(comp, 40), 1, new Rng(9), setup()); b.autoUlt = false; return b; };
    const empty = mk();
    expect(empty.castUlt(1.5)).toBe(false);
    const a = mk(), p = mk();
    for (const b of [a, p]) { b.ult!.gauge = ULT.max; b.ult!.fullAt = 0; }
    expect(a.castUlt(ULT.quality.auto)).toBe(true);
    expect(p.castUlt(ULT.quality.perfect)).toBe(true);
    a.step(0.1); p.step(0.1);
    const da = ultDamage(a), dp = ultDamage(p);
    expect(da).toBeGreaterThan(0);
    expect(dp / da).toBeGreaterThan(1.35);
    expect(dp / da).toBeLessThan(1.65);
    expect(p.events.find((e) => e.kind === "ult")!.amt).toBe(ULT.quality.perfect);
  });

  it("an out-of-range quality is clamped (a hostile UI value cannot make a giant ult)", () => {
    const b = new Battle(team(comp, 40), 1, new Rng(9), setup());
    b.ult!.gauge = ULT.max; b.ult!.fullAt = 0;
    b.castUlt(99);
    b.step(0.1);
    expect(b.events.find((e) => e.kind === "ult")!.amt).toBe(ULT.quality.perfect);
  });

  it("monster waves have no ult; a hero rival line-up (arena) gets one", () => {
    const mon = new Battle(team(comp, 40), 1, new Rng(1), setup());
    expect(mon.foeUlt).toBeNull();
    const s = team(comp, 40);
    const rivals = new Battle(s, 1, new Rng(1), {
      waves: [[{ defId: "h_chiyan", name: "對手", faction: "tian", arch: "hero", role: "striker", img: "heroes", stats: { hp: 5000, atk: 300, def: 100, spd: 100, crit: 0.05, critDmg: 1.5, dmgPct: 0, healPct: 0, lifesteal: 0, reflect: 0 } }]],
      limit: 60, bgId: "arena", label: "test",
    });
    expect(rivals.foeUlt?.def.faction).toBe("tian");
  });
});
