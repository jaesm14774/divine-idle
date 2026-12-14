// round 11: supports open the fight, and a support's overhealing becomes a capped 慈光 ward
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { Rng } from "../src/core/rng";
import { gauntlet, team } from "./counter_lib";

const comp = ["h_lingui", "h_yujian", "h_fenyu", "h_guanyin", "h_yunjie"];
const setup = () => gauntlet([["e_xiaogui", "e_xiaogui", "e_xiaogui"]], 30, 60);

describe("supports open the fight", () => {
  it("a support's first active is ready at once; others wait half a cooldown", () => {
    const b = new Battle(team(comp, 40), 1, new Rng(3), setup());
    const sup = b.allies.find((a) => a.role === "support")!;
    const other = b.allies.find((a) => a.role !== "support")!;
    expect(sup.skill!.cdUntil).toBe(B.supportOpen);
    expect(other.skill!.cdUntil).toBe((other.skill!.def.cd ?? 9) * 0.5);
  });

  it("holds its first cast while the team is whole, then answers the first hurt at once", () => {
    const b = new Battle(team(comp, 40), 1, new Rng(3), setup());
    b.autoUlt = false;
    const sup = b.allies.find((a) => a.role === "support")!;
    const cast = () => b.events.find((e) => e.kind === "cast" && e.text && e.src === sup.uid);
    b.step(0.6);
    if (b.allies.every((a) => a.hp >= a.maxHp * B.supportOpenHurt)) expect(cast()).toBeUndefined();
    const hurt = b.allies.find((a) => a !== sup)!;
    hurt.hp = Math.floor(hurt.maxHp * 0.5);
    const t0 = b.t;
    for (let i = 0; i < 60 && !cast(); i++) b.step(0.05);
    expect(cast()).toBeDefined();
    expect(cast()!.t - t0).toBeLessThan(2);
    for (const a of b.allies) {
      const wards = a.shields.filter((s) => s.ward);
      expect(wards.length).toBeLessThanOrEqual(1);
      for (const w of wards) expect(w.amt).toBeLessThanOrEqual(Math.floor(a.maxHp * B.overhealWardCap));
    }
    // the heal overflows on the gods who were not hurt, and that overflow becomes a ward
    expect(b.allies.some((a) => a.shields.some((s) => s.ward && s.amt > 0))).toBe(true);
  });
});
