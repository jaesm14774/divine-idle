import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { HEROES } from "../src/core/data";
import {
  applyOffline, claimQuick, createState, levelUpHero, mergeGear, pendingDao, daoNextStage, prestige,
  pullChances, rankUpHero, summon, addGear, equipGear, smeltGear, buyTalent, challengeNext, afterBattle,
} from "../src/core/game";
import { offlineCapHours } from "../src/core/formulas";
import { Rng } from "../src/core/rng";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import type { GearItem } from "../src/core/types";

const HOUR = 3_600_000;
class NeverLucky extends Rng { override next() { return 0.999; } }

describe("Offline earnings", () => {
  it("User who returns after 3 hours Given a cleared stage When loading Then gets proportional rewards", () => {
    const s = createState(1, 0); s.cleared = 20; s.savedAt = 0;
    const g0 = s.gold;
    const r = applyOffline(s, 3 * HOUR, new Rng(5));
    expect(r).not.toBeNull();
    expect(s.gold).toBeGreaterThan(g0);
    expect(r!.capped).toBe(false);
  });
  it("User away for 100 hours Then rewards stop at the cap", () => {
    const a = createState(1, 0); a.cleared = 20;
    const b = createState(1, 0); b.cleared = 20;
    const cap = offlineCapHours(a);
    const ra = applyOffline(a, 100 * HOUR, new Rng(5))!;
    const rb = applyOffline(b, cap * HOUR, new Rng(5))!;
    expect(ra.gold).toBe(rb.gold);
    expect(ra.capped).toBe(true);
  });
  it("User who reopens within a minute gets nothing and the clock still advances", () => {
    const s = createState(1, 0);
    expect(applyOffline(s, 30_000, new Rng(1))).toBeNull();
    expect(s.savedAt).toBe(30_000);
  });
  it("User who triggers the same offline period twice is not paid twice", () => {
    const s = createState(1, 0); s.cleared = 10;
    applyOffline(s, 2 * HOUR, new Rng(1));
    expect(applyOffline(s, 2 * HOUR, new Rng(1))).toBeNull();
  });
});

describe("Quick patrol", () => {
  it("User can claim only 3 times per day with a cooldown, and the count resets next day", () => {
    const s = createState(1, 0); s.cleared = s.maxCleared = B.quickMinStage;
    const rng = new Rng(1);
    expect(claimQuick(s, 1000, rng).ok).toBe(true);
    expect(claimQuick(s, 1500, rng).ok).toBe(false); // cooldown
    expect(claimQuick(s, 20_000, rng).ok).toBe(true);
    expect(claimQuick(s, 40_000, rng).ok).toBe(true);
    expect(claimQuick(s, 60_000, rng).ok).toBe(false); // daily cap
    expect(claimQuick(s, 60_000 + 26 * HOUR, rng).ok).toBe(true);
  });
});

describe("Summon", () => {
  it("User with 60 unlucky pulls Then the 60th pull is a guaranteed SSR", () => {
    const s = createState(1, 0); s.ticket = 200;
    const rng = new NeverLucky(1);
    let last = "";
    for (let i = 0; i < B.gacha.hardPity; i++) {
      const r = summon(s, 1, rng);
      expect(r.ok).toBe(true);
      if (r.ok) last = (r.value[0] as { rarity: string }).rarity;
    }
    expect(last).toBe("SSR");
    expect(s.gacha.sinceSSR).toBe(0);
  });
  it("User cannot summon without tickets and nothing is spent", () => {
    const s = createState(1, 0); s.ticket = 0;
    expect(summon(s, 1, new Rng(1)).ok).toBe(false);
    expect(s.gacha.total).toBe(0);
  });
  it("User's SSR chance never decreases while approaching pity", () => {
    const s = createState(1, 0);
    let prev = 0;
    for (let n = 0; n < B.gacha.hardPity; n++) {
      s.gacha.sinceSSR = n;
      const p = pullChances(s).ssr;
      expect(p).toBeGreaterThanOrEqual(prev); prev = p;
    }
  });
  it("User pulling a duplicate gets shards instead of a second copy", () => {
    const s = createState(1, 0); s.ticket = 500;
    const rng = new Rng(3);
    for (let i = 0; i < 50; i++) summon(s, 10, rng);
    expect(Object.keys(s.heroes).length).toBeLessThanOrEqual(HEROES.length);
    expect(Object.values(s.heroes).some((h) => h.shards > 0)).toBe(true);
  });
});

describe("Hero growth", () => {
  it("User cannot level past the rank cap until ranking up", () => {
    const s = createState(1, 0); s.gold = 1e12; s.dew = 1e6;
    levelUpHero(s, "h_puti", 500);
    expect(s.heroes.h_puti!.level).toBe(B.rankLevelCap(0));
    expect(levelUpHero(s, "h_puti").ok).toBe(false);
    expect(rankUpHero(s, "h_puti").ok).toBe(true);
    expect(levelUpHero(s, "h_puti").ok).toBe(true);
  });
  it("User with not enough gold keeps their gold", () => {
    const s = createState(1, 0); s.gold = 0;
    expect(levelUpHero(s, "h_puti").ok).toBe(false);
    expect(s.gold).toBe(0);
  });
});

describe("Gear", () => {
  const mk = (s: ReturnType<typeof createState>, tier: number, slot: GearItem["slot"] = "weapon") =>
    addGear(s, { uid: s.nextGearUid++, set: "tiangang", slot, tier, level: 0 });
  it("User merging 3 same-tier items Then gets 1 item of the next tier", () => {
    const s = createState(1, 0);
    mk(s, 0); mk(s, 0); mk(s, 0);
    const r = mergeGear(s, "weapon", 0, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.gear.length).toBe(1);
    expect(s.gear[0]!.tier).toBe(1);
  });
  it("User cannot merge with fewer than 3 items or smelt an equipped item", () => {
    const s = createState(1, 0);
    mk(s, 0); mk(s, 0);
    expect(mergeGear(s, "weapon", 0, new Rng(1)).ok).toBe(false);
    equipGear(s, "h_puti", s.gear[0]!.uid);
    expect(smeltGear(s, s.gear[0]!.uid).ok).toBe(false);
  });
  it("User never holds more items than the bag cap", () => {
    const s = createState(1, 0);
    for (let i = 0; i < B.gearCap + 30; i++) mk(s, 0);
    expect(s.gear.length).toBeLessThanOrEqual(B.gearCap);
  });
});

describe("Prestige", () => {
  it("User cannot prestige too early; afterwards keeps heroes and dao but resets progress", () => {
    const s = createState(1, 0);
    expect(prestige(s).ok).toBe(false);
    s.cleared = 60; s.maxCleared = 60; s.gold = 5000; s.heroes.h_puti!.level = 40;
    const gain = pendingDao(s);
    expect(gain).toBeGreaterThan(0);
    expect(prestige(s).ok).toBe(true);
    expect(s.dao).toBe(gain);
    expect(s.cleared).toBe(0);
    expect(s.stage).toBe(1);
    expect(s.heroes.h_puti!.level).toBe(1);
    expect(s.maxCleared).toBe(60);
  });
  it("only progress past the rebirth record pays: farming the same stage again pays nothing, pushing further pays the difference", () => {
    const s = createState(1, 0);
    s.cleared = s.maxCleared = 150;
    const first = pendingDao(s);
    expect(first).toBe(B.daoTotal(150));
    expect(prestige(s).ok).toBe(true);
    expect(s.prestige.best).toBe(150);
    s.cleared = 150;
    expect(pendingDao(s)).toBe(0);
    const r = prestige(s);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.msg).toMatch(/第 150 關/);
    expect(s.cleared).toBe(150); // nothing was reset
    s.cleared = 180;
    expect(pendingDao(s)).toBe(B.daoTotal(180) - B.daoTotal(150));
    expect(prestige(s).ok).toBe(true);
    expect(s.dao).toBe(B.daoTotal(180)); // two rebirths pay exactly what one rebirth at the record would
    expect(daoNextStage(s)).toBeGreaterThan(180);
  });
  it("User spending dao on a talent raises its level and cannot overspend", () => {
    const s = createState(1, 0); s.dao = 1;
    expect(buyTalent(s, "t_atk").ok).toBe(true);
    expect(buyTalent(s, "t_atk").ok).toBe(false);
    expect(s.dao).toBe(0);
  });
});

describe("Battle and session", () => {
  it("User replaying the same seed Then sees exactly the same fight", () => {
    const run = () => {
      const s = createState(7, 0);
      const b = new Battle(s, 3, new Rng(99));
      const res = b.runToEnd();
      return [res, b.t.toFixed(1), b.kills, b.events.length];
    };
    expect(run()).toEqual(run());
  });
  it("User losing a stage Then falls back to farming the last cleared stage and stops auto-push", () => {
    const s = createState(1, 0); s.cleared = 5; s.stage = 6; s.autoPush = true;
    afterBattle(s, false);
    expect(s.stage).toBe(5);
    expect(s.autoPush).toBe(false);
    // losing the farm stage too steps back one more, so an idle team cannot lose the same farm stage forever
    afterBattle(s, false);
    expect(s.stage).toBe(4);
    afterBattle(s, true);
    expect(s.stage).toBe(4);
    challengeNext(s);
    expect(s.stage).toBe(6);
  });
  it("User winning stage 1 Then the next stage opens and gold is earned", () => {
    const store = new MemorySaveStore();
    const se = new Session(store, () => 0, 1);
    for (let i = 0; i < 2000 && se.state.cleared < 1; i++) se.update(0.1);
    expect(se.state.cleared).toBeGreaterThanOrEqual(1);
    expect(se.state.gold).toBeGreaterThan(100);
  });
  it("User closing and reopening the game Then progress is restored from the save", () => {
    const store = new MemorySaveStore();
    let now = 0;
    const a = new Session(store, () => now, 1);
    for (let i = 0; i < 3000; i++) a.update(0.1);
    const cleared = a.state.cleared;
    a.save();
    now = 2 * HOUR;
    const b = new Session(store, () => now, 1);
    expect(b.state.cleared).toBe(cleared);
    expect(b.offlineReward).not.toBeNull();
  });
});

describe("rebirth record in old saves", () => {
  it("a save from before the record gets the stage whose record is worth all the 道果 it ever earned", async () => {
    const { normalize } = await import("../src/core/save");
    const old = createState(1, 0) as unknown as Record<string, unknown>;
    const p = old.prestige as Record<string, unknown>; delete p.best;
    old.dao = 100; p.daoSpent = 58;
    const s = normalize(JSON.parse(JSON.stringify(old)), 0);
    expect(B.daoTotal(s.prestige.best)).toBeLessThanOrEqual(158);
    expect(B.daoTotal(s.prestige.best + 1)).toBeGreaterThan(158);
    const fresh = normalize(JSON.parse(JSON.stringify(createState(1, 0))), 0);
    expect(fresh.prestige.best).toBe(0);
  });
});
