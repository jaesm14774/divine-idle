// v11 comprehensive tests: 三界爭鋒 (war map, siege attrition, fatigue, garrison, AI diplomacy, season),
// 巔峰論劍 (3v3 田忌賽馬 ordering, scouting, trickster swap), 奇遇抉擇 (triggers, follow-up flags, buffs),
// monetization redesign (×4 speed free at stage 20, 爭鋒戰令, 宗門旗號), bulk growth policies, save v10→v11 migration.
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { oneClickGrow } from "../src/core/bulk";
import { HEROES } from "../src/core/data";
import { createState } from "../src/core/game";
import {
  ADV, adventureBuff, maybeTriggerAdventure, resolveAdventure,
} from "../src/core/modes/adventure";
import {
  PEAK, abandonPeak, getPeakRun, peakOpponents, preparePeakRound, scoutPeakRun, startPeakMatch, swapPeakOrder,
} from "../src/core/modes/peak";
import {
  WAR, WAR_NODES, adjacentTo, advanceWar, allySect, autoFillSquads, claimWarSeasonReward,
  declareWar, ensureWar, garrisonNode, giftSect, prepareWarAttack, scoutNode, scoutsPerDay,
  setSquad, sowDiscord, squadHeroes, warUnlocked,
} from "../src/core/modes/war";
import { WPASS, perks, purchase, selectWarBanner } from "../src/core/premium";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";
import type { GameState } from "../src/core/types";

const DAY = 86_400_000;
const NOW = 40 * DAY + 3_600_000;

function warReadyState(stage = 35): GameState {
  const s = createState(11, NOW);
  s.maxCleared = stage; s.cleared = stage; s.stage = stage; s.gold = 1e8; s.dew = 1e5;
  // give 12 heroes so 3 full squads can be built
  for (const h of HEROES.slice(0, 12)) {
    s.heroes[h.id] = { level: 40, star: 1, rank: 2, shards: 0 };
  }
  s.team = HEROES.slice(0, 5).map((h) => h.id);
  autoFillSquads(s);
  return s;
}

describe("三界爭鋒 (territory war)", () => {
  it("locks before stage 25 and enforces adjacency + 20m declaration lock", () => {
    const s = createState(1, NOW);
    expect(warUnlocked(s)).toBe(false);
    expect(declareWar(s, NOW, 4).ok).toBe(false);

    const w = warReadyState(30);
    expect(warUnlocked(w)).toBe(true);
    const b = ensureWar(w, NOW);
    // node 12 (天門) is not adjacent to node 0 (我方宗門)
    expect(adjacentTo(b, "me")).not.toContain(12);
    expect(declareWar(w, NOW, 12).ok).toBe(false);
    // node 4 (青玉靈脈) IS adjacent to node 0
    expect(declareWar(w, NOW, 4).ok).toBe(true);
    expect(b.nodes[4]!.declBy).toBe("me");
    expect(b.nodes[4]!.declUntil).toBe(NOW + WAR.declMs);
    // cannot declare twice on same locked node
    expect(declareWar(w, NOW, 4).ok).toBe(false);
  });

  it("garrisoned squad cannot attack; uniqueness across squads is enforced", () => {
    const s = warReadyState(30);
    const h0 = HEROES[0]!.id;
    setSquad(s, 0, [h0]);
    setSquad(s, 1, [h0]); // moves h0 from squad 0 to squad 1
    expect(squadHeroes(s, 0)).not.toContain(h0);
    expect(squadHeroes(s, 1)).toContain(h0);

    autoFillSquads(s);
    ensureWar(s, NOW);
    expect(garrisonNode(s, NOW, 0, 0).ok).toBe(true);
    expect(declareWar(s, NOW, 4).ok).toBe(true);
    // squad 0 is garrisoned on node 0, so it cannot attack node 4
    expect(prepareWarAttack(s, NOW, 4, 0, new Rng(1)).ok).toBe(false);
    // squad 1 is free and can attack!
    const atk = prepareWarAttack(s, NOW, 4, 1, new Rng(1));
    expect(atk.ok).toBe(true);
  });

  it("siege battle runs, captures node on win, and preserves defender HP on loss", () => {
    const s = warReadyState(30);
    const b = ensureWar(s, NOW);
    expect(declareWar(s, NOW, 4).ok).toBe(true);
    const r = prepareWarAttack(s, NOW, 4, 0, new Rng(5));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // simulate a win
    const res = r.value.onEnd(true);
    expect(res.won).toBe(true);
    expect(b.nodes[4]!.owner).toBe("me");
    expect(b.scores.me).toBeGreaterThan(0);

    // test partial damage preservation on loss on another adjacent node (node 8)
    expect(declareWar(s, NOW, 8).ok).toBe(true);
    const r2 = prepareWarAttack(s, NOW, 8, 1, new Rng(7));
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    const bat = new Battle(s, 30, new Rng(7), r2.value.setup);
    // drop enemy HP to half manually and end as loss
    for (const e of bat.enemies) e.hp = Math.floor(e.maxHp * 0.5);
    r2.value.onEnd(false, bat);
    expect(b.nodes[8]!.owner).toBe("yao");
    expect(b.nodes[8]!.defs[0]!.hp).toBeCloseTo(0.5, 1);
  });

  it("scouting, diplomacy (gift/ally/discord), AI simulation and 3-day season settlement work", () => {
    const s = warReadyState(35);
    const b = ensureWar(s, NOW);
    expect(scoutNode(s, NOW, 4).ok).toBe(true);
    expect(b.nodes[4]!.scouted).toBe(true);
    expect(sowDiscord(s, NOW, "s1", "s2").ok).toBe(true);
    expect(b.aiMood["s1:s2"]).toBe(-40);
    // 萬象閣 starts at mood 20 -> two gifts reach 50 >= 40 -> can ally
    expect(giftSect(s, NOW, "s3").ok).toBe(true);
    expect(giftSect(s, NOW, "s3").ok).toBe(true);
    expect(allySect(s, NOW, "s3").ok).toBe(true);
    expect(b.allied.s3).toBe(true);

    // advance 2 hours: scores accumulate
    advanceWar(s, NOW + 2 * 3_600_000);
    expect(b.scores.me).toBeGreaterThan(0);

    // advance past 3-day season rollover: lastSeason reward becomes claimable
    advanceWar(s, NOW + 4 * DAY);
    const b2 = ensureWar(s, NOW + 4 * DAY);
    expect(b2.lastSeason).not.toBeNull();
    expect(b2.lastSeason?.claimed).toBe(false);
    const jadeBefore = s.premium.jade;
    expect(claimWarSeasonReward(s, NOW + 4 * DAY).ok).toBe(true);
    expect(s.premium.jade).toBeGreaterThan(jadeBefore);
  });
});

describe("巔峰論劍 (3v3 田忌賽馬)", () => {
  it("generates 4 opponents with strong/mid/weak teams, allows order swap and scouting", () => {
    const s = warReadyState(35);
    const opps = peakOpponents(s);
    expect(opps.length).toBe(4);
    const start = startPeakMatch(s, 0, new Rng(12));
    expect(start.ok).toBe(true);
    const run = getPeakRun(s)!;
    expect(run.myOrder).toEqual([0, 1, 2]);
    expect(swapPeakOrder(s, 0, 2).ok).toBe(true);
    expect(run.myOrder).toEqual([2, 1, 0]);
    expect(scoutPeakRun(s).ok).toBe(true);
    expect(run.foe.scouted).toBe(true);

    const rd1 = preparePeakRound(s);
    expect(rd1.ok).toBe(true);
    if (rd1.ok) {
      rd1.value.onEnd(true);
      expect(run.myWins).toBe(1);
      // after round 1 starts, order is locked
      expect(swapPeakOrder(s, 0, 1).ok).toBe(false);
    }
    expect(abandonPeak(s).ok).toBe(true);
    expect(getPeakRun(s)).toBeNull();
  });
});

describe("奇遇抉擇 (narrative dilemma cards)", () => {
  it("triggers at stage 3, resolves choices, sets follow-up flags, and grants campaign buffs", () => {
    const s = createState(4, NOW);
    expect(maybeTriggerAdventure(s, NOW, new Rng(1))).toBeNull();
    s.maxCleared = ADV.unlock; s.cleared = ADV.unlock;
    const ev = maybeTriggerAdventure(s, NOW, new Rng(1));
    expect(ev).not.toBeNull();
    expect(s.adventure.pending).toBe(ev!.id);

    // Force wounded_fox -> save -> unlocks follow-up fox_repay
    s.adventure.pending = "wounded_fox";
    const r1 = resolveAdventure(s, "save", NOW, new Rng(2));
    expect(r1.ok).toBe(true);
    expect(s.adventure.flags).toContain("saved_fox");
    // Advance stage to trigger next event: follow-up fox_repay is prioritized!
    s.maxCleared = s.adventure.nextStage; s.cleared = s.maxCleared;
    const nextEv = maybeTriggerAdventure(s, NOW + 1000, new Rng(3));
    expect(nextEv?.id).toBe("fox_repay");
    expect(resolveAdventure(s, "bless", NOW + 1000, new Rng(3)).ok).toBe(true);
    const buff = adventureBuff(s);
    expect(buff).not.toBeNull();
    expect(buff!.atk).toBeCloseTo(0.15);
  });
});

describe("v11 monetization, bulk policy & save migration", () => {
  it("unlocks ×4 speed for free at stage 20 without spending anything", () => {
    const s = createState(1, NOW);
    expect(s.premium.paid).toBe(0);
    expect(perks(s).speed4).toBe(false);
    s.maxCleared = 20;
    expect(perks(s).speed4).toBe(true);
  });

  it("爭鋒戰令 grants +1 daily scout and 宗門旗號 is cosmetic-only", () => {
    const s = warReadyState(30);
    const sc0 = scoutsPerDay(s, NOW);
    expect(purchase(s, WPASS.id, NOW).ok).toBe(true);
    expect(scoutsPerDay(s, NOW)).toBe(sc0 + 1);
    s.premium.jade = 500;
    expect(selectWarBanner(s, "jade").ok).toBe(true);
    expect(s.premium.warBanner).toBe("jade");
  });

  it("bulk growth policy 'team' never spends gold on Lv1 benched heroes", () => {
    const s = createState(1, NOW);
    s.gold = 10000;
    const benchId = HEROES.find((h) => !s.team.includes(h.id))!.id;
    s.heroes[benchId] = { level: 1, star: 0, rank: 0, shards: 0 };
    oneClickGrow(s, "team");
    expect(s.heroes[benchId]!.level).toBe(1);
    oneClickGrow(s, "even");
    expect(s.heroes[benchId]!.level).toBeGreaterThan(1);
  });

  it("migrates a v10 save cleanly to v11 with default war / peak / adventure", () => {
    const s = createState(9, NOW);
    const v10 = JSON.parse(serialize(s));
    v10.version = 10;
    delete v10.war; delete v10.peak; delete v10.adventure;
    const loaded = deserialize(JSON.stringify(v10), NOW);
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(11);
    expect(loaded!.war.squads.length).toBe(3);
    expect(loaded!.peak.rating).toBe(1000);
    expect(loaded!.adventure.nextStage).toBe(3);
  });
});
