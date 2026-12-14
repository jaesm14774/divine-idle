// Fixes from the ninth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { addMerit, convertOverflow, createState, levelCap, incenseDue, offerIncense, prestige, rebirthBoost, rebirthWorth, summon } from "../src/core/game";
import { HEROES } from "../src/core/data";
import { checkOffers, liveOffers } from "../src/core/premium";
import { afterBattle, onStageWin } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { B } from "../src/core/balance";
import * as fs from "fs";
import { normalize } from "../src/core/save";
import { catchUpSeat, trial } from "../src/core/autoteam";
import { catchUpHero, spendLeftovers } from "../src/core/bulk";

describe("playtest fixes, round 9", () => {
  it("a big 輪迴 step still waits until the wall has held for a while", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 68;
    expect(rebirthBoost(s).big).toBe(true);
    s.recordAt = 1_000_000;
    expect(rebirthWorth(s, 1_000_000 + 60_000)).toBe(false);
    expect(rebirthWorth(s, 1_000_000 + B.rebirthBigStallMs)).toBe(true);
  });
  it("傳功 picks the seat by real fights and needs no 仙露 for 境界", async () => {
    // wall236 was recorded before 站位 (GAME_DESIGN §3.11): with lanes the same five gods break it just by standing differently
    const { LANES } = await import("../src/core/lanes"); LANES.on = false;
    try {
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
    } finally { LANES.on = true; }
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
  it("shards past 5★ turn into 仙露 instead of piling up", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 200;
    const id = Object.keys(s.heroes)[0]!;
    s.heroes[id]!.star = B.maxStar; s.heroes[id]!.shards = 50;
    const dew0 = s.dew;
    expect(convertOverflow(s, id)).toBeGreaterThan(0);
    expect(s.heroes[id]!.shards).toBe(0);
    expect(s.dew).toBeGreaterThan(dew0);
    // a god below 5★ keeps every shard it can still use
    s.heroes[id]!.star = 3; s.heroes[id]!.shards = 300;
    convertOverflow(s, id);
    expect(s.heroes[id]!.shards).toBe((B.starShards[3] as number) + (B.starShards[4] as number));
  });
  it("a pulled duplicate of a 5★ god shows the 仙露 it made", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 200; s.ticket = 200;
    for (const h of HEROES) s.heroes[h.id] = { level: 1, star: B.maxStar, rank: 0, shards: 0 };
    const r = summon(s, 10, new Rng(5));
    expect(r.ok).toBe(true);
    if (r.ok) for (const p of r.value) { expect(p.isNew).toBe(false); expect(p.dew).toBeGreaterThan(0); }
    for (const h of HEROES) expect(s.heroes[h.id]!.shards).toBe(0);
  });
  it("香火功德 pays toward the next level and the leftover 靈石 of a rebirth is not all lost", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.incenseUnlock + 10;
    const full = incenseDue(s);
    expect(addMerit(s, full * 0.4)).toBe(0);
    expect(incenseDue(s)).toBe(Math.ceil(full * 0.6));
    s.gold = incenseDue(s);
    expect(offerIncense(s).ok).toBe(true);
    expect(s.gold).toBe(0); expect(s.prestige.merit).toBe(0); expect(s.prestige.incense).toBe(1);
    // several levels at once
    expect(addMerit(s, B.incenseCost(1) + B.incenseCost(2) + 5)).toBe(2);
    expect(s.prestige.merit).toBe(5);
    // a rebirth offers half of the 靈石 left
    const lv = s.prestige.incense!;
    s.gold = B.incenseCost(lv) * 4;
    prestige(s, 0);
    expect(s.prestige.incense!).toBeGreaterThan(lv);
  });
  it("nothing goes to 香火 before it opens", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 30;
    expect(addMerit(s, 1e12)).toBe(0);
    expect(s.prestige.merit ?? 0).toBe(0);
  });
  it("once every god is at 5★, 仙露 above two hours of income becomes 功德", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 300;
    for (const h of HEROES) s.heroes[h.id] = { level: 1, star: B.maxStar, rank: 0, shards: 0 };
    const ids = s.team.filter(Boolean) as string[];
    s.dew = 1e9;
    expect(spendLeftovers(s, ids)).toEqual([]); // the line-up is not at its top level and rank yet: 仙露 stays
    expect(s.dew).toBe(1e9);
    for (const id of ids) { const h = s.heroes[id]!; h.rank = B.maxRank; h.level = levelCap(h); }
    expect(spendLeftovers(s, ids).length).toBe(1);
    expect(s.dew).toBeLessThan(1e9); expect(s.dew).toBeGreaterThan(0);
    expect((s.prestige.merit ?? 0) + (s.prestige.incense ?? 0)).toBeGreaterThan(0);
  });
  it("no gift offer before stage 20, and only one at a time", () => {
    const s = createState(3, 0);
    s.premium.loseStreak = 3; s.gacha.sinceSSR = 60; s.maxCleared = s.cleared = 12;
    expect(checkOffers(s, 0)).toEqual([]);
    s.maxCleared = s.cleared = 30;
    expect(checkOffers(s, 0).length).toBe(1);
    expect(checkOffers(s, 1000)).toEqual([]); // the second waits while the first is up
    const later = 3_600_001;
    expect(liveOffers(s, later).length).toBe(0);
    expect(checkOffers(s, later).length).toBe(1);
  });
  it("farm wins between wall tries do not end the losing streak", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 25; s.stage = 26; s.autoPush = true;
    for (let i = 0; i < 3; i++) {
      afterBattle(s, false); // lost the wall
      expect(s.stage).toBe(25);
      onStageWin(s, s.stage, new Rng(i)); afterBattle(s, true); // a farm win
      s.stage = 26; s.autoPush = true;
    }
    expect(s.premium.loseStreak).toBe(3);
    onStageWin(s, 26, new Rng(9));
    expect(s.premium.loseStreak).toBe(0);
  });
});

