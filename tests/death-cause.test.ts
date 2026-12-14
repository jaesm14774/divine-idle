// 15th playtest: a fallen god says who felled it and how, so the player can see why one lane died first.
import { describe, expect, it } from "vitest";
import { Battle, type BattleSetup, type FoeSpec } from "../src/core/battle";
import { createState } from "../src/core/game";
import { enemyStats } from "../src/core/formulas";
import { Rng } from "../src/core/rng";

describe("death cause", () => {
  it("Given a god falls to a monster, Then its death event names the monster and how (melee / spell / burn / boss)", () => {
    const s = createState(1, 0);
    for (const h of Object.values(s.heroes)) h.level = 1;
    const foe = (arch: "brute" | "caster"): FoeSpec => ({ defId: "e_shanxiao", name: arch, faction: "yao", arch, role: arch, stats: enemyStats(arch, 120), img: "enemies", skill: null });
    const setup: BattleSetup = { waves: [[foe("brute"), foe("brute"), foe("caster")]], limit: 90, bgId: "tower", label: "t" };
    const b = new Battle(s, 1, new Rng(5), setup);
    for (let i = 0; i < 900 && b.result === "ongoing"; i++) b.step(0.1);
    const deaths = b.events.filter((e) => e.kind === "death" && b.allies.some((a) => a.uid === e.dst));
    expect(deaths.length).toBeGreaterThan(0);
    for (const d of deaths) {
      expect(b.enemies.some((x) => x.uid === d.src)).toBe(true);
      expect(["近戰", "法術", "灼燒", "首領", "鬥法"]).toContain(d.text);
    }
  });
});
