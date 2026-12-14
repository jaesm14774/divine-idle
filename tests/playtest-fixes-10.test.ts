import { describe, expect, it } from "vitest";
import { createState, rebirthWorth } from "../src/core/game";
import { deserialize, serialize } from "../src/core/save";
import { B } from "../src/core/balance";

describe("round 10: stall and climb count play time", () => {
  it("time away does not count as being stuck", async () => {
    const { Session } = await import("../src/core/session");
    const { MemorySaveStore } = await import("../src/core/save");
    let now = 1_000_000;
    const se = new Session(new MemorySaveStore(), () => now, 1);
    for (let i = 0; i < 50; i++) { now += 100; se.update(0.1, 1); }
    const p0 = se.state.playMs!;
    expect(p0).toBeGreaterThan(4000);
    now += 8 * 3600_000; // a night away
    se.update(0.1, 1);
    expect(se.state.playMs! - p0).toBeLessThan(2000);
  });

  it("the rebirth hint waits for play time, not the clock", () => {
    const s = createState(3, 0);
    s.cleared = s.maxCleared = 150; s.recordAt = 0; s.playMs = 60_000;
    expect(rebirthWorth(s, s.playMs)).toBe(false);
    s.playMs = B.rebirthBigStallMs;
    expect(rebirthWorth(s, s.playMs)).toBe(true);
  });

  it("an old save's wall-clock stamps start again from 0 of play", () => {
    const s = createState(3, 0);
    s.recordAt = 1_772_000_000_000; s.prestige.climb = { at: 1_771_000_000_000, to: 200, ms: 3600_000 };
    const raw = JSON.parse(serialize(s)); delete raw.playMs;
    const back = deserialize(JSON.stringify(raw), 1_773_000_000_000)!;
    expect(back.playMs).toBe(0);
    expect(back.recordAt).toBe(0);
    expect(back.prestige.climb).toEqual({ at: 0, to: 200, ms: 3600_000 });
    // a new save keeps its play stamps
    s.playMs = 90_000; s.recordAt = 50_000;
    expect(deserialize(serialize(s), 1_773_000_000_000)!.recordAt).toBe(50_000);
  });
});

describe("round 10: 前世之路", () => {
  it("pathPass needs the wall, a stage an earlier life passed, and that life's 戰力", async () => {
    const { pathPass, recordPath } = await import("../src/core/game");
    const { teamPower } = await import("../src/core/formulas");
    const s = createState(3, 0);
    s.cleared = s.maxCleared = 10; s.prestige.best = 20;
    const p = teamPower(s);
    expect(pathPass(s, 11)).toBe(false); // no record yet
    s.prestige.path = { 11: p, 12: p, 25: 0 };
    expect(pathPass(s, 11)).toBe(true);
    expect(pathPass(s, 12)).toBe(false); // not the wall
    s.prestige.path[11] = p + 1;
    expect(pathPass(s, 11)).toBe(false); // short of that life's power
    s.cleared = 24;
    expect(pathPass(s, 25)).toBe(false); // past the best life
    // recordPath keeps the lowest power a stage fell to
    recordPath(s, 30);
    expect(s.prestige.path[30]).toBe(p);
    s.prestige.path[30] = p - 5; recordPath(s, 30);
    expect(s.prestige.path[30]).toBe(p - 5);
  });

  it("a lost fight at such a stage counts as a clear, and only then", async () => {
    const { Session } = await import("../src/core/session");
    const { MemorySaveStore } = await import("../src/core/save");
    const run = (path: boolean) => {
      const se = new Session(new MemorySaveStore(), () => 0, 1);
      const s = se.state;
      s.cleared = s.maxCleared = 150; s.prestige.best = 300; s.stage = 151; s.autoPush = true;
      if (path) s.prestige.path = { 151: 0 };
      se.restartBattle();
      for (let i = 0; i < 4000 && s.cleared === 150 && !se.lastReport; i++) se.update(0.1, 1);
      return se;
    };
    const off = run(false);
    expect(off.state.cleared).toBe(150);
    expect(off.lastReport?.result).toBe("lose");
    const on = run(true);
    expect(on.state.cleared).toBe(151);
    expect(on.lastReport?.result).toBe("win");
    expect(on.lastClear?.path).toBe(true);
  });

  it("the save keeps a clean path map", () => {
    const s = createState(3, 0);
    (s.prestige as any).path = { 12: 500, x: 3, 0: 9, 13: -1, 14: "a", 15: 700.5 };
    const back = deserialize(serialize(s), 0)!;
    expect(back.prestige.path).toEqual({ 12: 500, 15: 700.5 });
  });
});

describe("round 10: 自動找打法 and gear", () => {
  it("autoPlanDue runs once per wall, again after +3% 戰力 or on a new wall", async () => {
    const { autoPlanDue, AUTO_PLAN_POWER } = await import("../src/core/autoteam");
    const { teamPower } = await import("../src/core/formulas");
    const s = createState(3, 0);
    s.cleared = 40;
    expect(autoPlanDue(s)).toBe(true);
    const p = teamPower(s);
    s.autoPlanAt = { stage: 41, power: p };
    expect(autoPlanDue(s)).toBe(false);
    s.autoPlanAt = { stage: 41, power: p / AUTO_PLAN_POWER };
    expect(autoPlanDue(s)).toBe(true);
    s.autoPlanAt = { stage: 40, power: p };
    expect(autoPlanDue(s)).toBe(true);
    s.autoPlanOff = true;
    expect(autoPlanDue(s)).toBe(false);
  });

  it("runAutoPlan marks the wall it looked at", async () => {
    const { runAutoPlan, autoPlanDue } = await import("../src/core/autoteam");
    const s = createState(3, 0);
    s.cleared = 5;
    const r = runAutoPlan(s);
    expect(s.autoPlanAt?.stage).toBe(6);
    expect(autoPlanDue(s)).toBe(false);
    if (!r.applied) expect(r.msg).toBe("");
  });

  it("autoEquip leaves top items where they are", async () => {
    const { HEROES } = await import("../src/core/data");
    const { addGear, autoEquip, rollGear } = await import("../src/core/game");
    const { Rng } = await import("../src/core/rng");
    const s = createState(1, 0);
    for (const h of HEROES.slice(0, 5)) s.heroes[h.id] = { level: 10, rank: 0, star: 1, shards: 0 };
    s.team = HEROES.slice(0, 5).map((h) => h.id);
    const rng = new Rng(7);
    for (let i = 0; i < 60; i++) addGear(s, rollGear(s, 50, rng));
    autoEquip(s);
    // a plan moves gear between two fielded gods: the next press keeps that
    const [a, b] = s.team as string[];
    const slot = Object.keys(s.equipped[a!]!)[0] as import("../src/core/types").Slot;
    const ua = s.equipped[a!]![slot]!, ub = s.equipped[b!]![slot]!;
    s.equipped[a!]![slot] = ub; s.equipped[b!]![slot] = ua;
    expect(autoEquip(s)).toBe(0);
    expect(s.equipped[a!]![slot]).toBe(ub);
  });
});
