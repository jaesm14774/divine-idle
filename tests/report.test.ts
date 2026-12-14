import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { createState } from "../src/core/game";
import { battleReport } from "../src/core/report";
import { Rng } from "../src/core/rng";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";

describe("戰報 (battle report)", () => {
  it("User winning an easy stage Then the report adds up the team's damage and names an MVP", () => {
    const s = createState(7, 0);
    const b = new Battle(s, 1, new Rng(3));
    expect(b.runToEnd()).toBe("win");
    const r = battleReport(b);
    expect(r.result).toBe("win");
    expect(r.heroes.length).toBe(b.allies.length);
    const dealt = r.heroes.reduce((a, h) => a + h.dealt, 0);
    expect(dealt).toBe(b.dmgDealt);
    expect(r.mvp).toBe(r.heroes[0]!.name);
    expect(r.heroes.reduce((a, h) => a + h.share, 0)).toBeCloseTo(1, 5);
    expect(r.foeHpLeft).toBe(0);
    expect(r.notes).toEqual([]);
  });

  it("User losing a stage far above their power Then the report says how far they got and gives advice", () => {
    const s = createState(7, 0);
    const b = new Battle(s, 120, new Rng(3));
    expect(b.runToEnd()).toBe("lose");
    const r = battleReport(b);
    expect(r.result).toBe("lose");
    expect(r.wave).toBeGreaterThanOrEqual(1);
    expect(r.wave).toBeLessThanOrEqual(r.waves);
    expect(r.foeHpLeft).toBeGreaterThan(0);
    expect(r.heroes.some((h) => h.taken > 0)).toBe(true);
    expect(r.notes.length).toBeGreaterThan(0);
  });

  it("User reading a report Then the battle itself is unchanged", () => {
    const s = createState(7, 0);
    const b = new Battle(s, 2, new Rng(9));
    b.runToEnd();
    const before = JSON.stringify(b.events);
    battleReport(b);
    expect(JSON.stringify(b.events)).toBe(before);
  });

  it("User finishing a campaign fight in a session Then the last report is kept for the 戰況 panel", () => {
    const se = new Session(new MemorySaveStore(), () => 0, 1);
    expect(se.lastReport).toBeNull();
    for (let i = 0; i < 2000 && !se.lastReport; i++) se.update(0.1);
    expect(se.lastReport).not.toBeNull();
    expect(se.lastReport!.stage).toBe(1);
    expect(se.lastReport!.heroes.length).toBeGreaterThan(0);
  });

  it("User losing with a support already fielded Then the report never tells them to add a support", () => {
    const s = createState(7, 0);
    for (const id of ["h_yinhun", "h_wukong", "h_zeus", "h_nezha", "h_odin"]) s.heroes[id] = { level: 20, rank: 0, star: 1, shards: 0 } as never;
    s.team = ["h_yinhun", "h_wukong", "h_zeus", "h_nezha", "h_odin"];
    s.equipped = {};
    let checked = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const b = new Battle(s, 120, new Rng(seed));
      if (b.runToEnd() !== "lose") continue;
      const notes = battleReport(b).notes.join("\n");
      expect(notes).not.toContain("放一位輔助上場");
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});
