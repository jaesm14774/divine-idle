// Fixes from the ninth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, rebirthBoost, rebirthWorth } from "../src/core/game";
import { B } from "../src/core/balance";
import * as fs from "fs";
import { normalize } from "../src/core/save";
import { catchUpSeat, trial } from "../src/core/autoteam";
import { catchUpHero } from "../src/core/bulk";

describe("playtest fixes, round 9", () => {
  it("a big 輪迴 step still waits until the wall has held for a while", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 68;
    expect(rebirthBoost(s).big).toBe(true);
    s.recordAt = 1_000_000;
    expect(rebirthWorth(s, 1_000_000 + 60_000)).toBe(false);
    expect(rebirthWorth(s, 1_000_000 + B.rebirthBigStallMs)).toBe(true);
  });
  it("傳功 picks the seat by real fights and needs no 仙露 for 境界", () => {
    const s = normalize(JSON.parse(fs.readFileSync("tests/fixtures/wall236.json", "utf8")), 0);
    s.dew = 0;
    const stage = s.cleared + 1, seeds = [101, 103, 107, 109, 113, 127];
    const base = trial(s, s.team, stage, seeds);
    const bench = Object.keys(s.heroes).filter((id) => !s.team.includes(id) && s.heroes[id]!.level === 1);
    expect(bench.length).toBeGreaterThan(0);
    let seen = 0;
    for (const id of bench) {
      const seat = catchUpSeat(s, id);
      if (!seat) continue;
      seen++;
      expect(seat).toContain(id);
      const c = structuredClone(s); expect(catchUpHero(c, id).ok).toBe(true);
      expect(c.dew).toBe(0); // the 境界 came free
      expect(c.heroes[id]!.rank).toBeGreaterThan(0);
      expect(trial(c, seat, stage, seeds).wins).toBeGreaterThanOrEqual(base.wins);
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("early spikes, round 9", () => {
  it("a patrol in the first chapters pays half an hour, and 周天試煉 opens later", async () => {
    const { claimQuick } = await import("../src/core/game");
    const { Rng } = await import("../src/core/rng");
    const { idleRatePerHour } = await import("../src/core/formulas");
    const s = createState(3, 0); s.maxCleared = s.cleared = 21;
    const g0 = s.gold;
    expect(claimQuick(s, 1e9, new Rng(1)).ok).toBe(true);
    expect(s.gold - g0).toBeLessThanOrEqual(idleRatePerHour(s, 21).gold * B.quickEarlyHours * 1.01 + 1);
    expect(B.weekly.minStage).toBeGreaterThanOrEqual(60);
  });
});
