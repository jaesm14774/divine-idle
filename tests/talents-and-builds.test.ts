import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { HEROES } from "../src/core/data";
import { setBonuses } from "../src/core/formulas";
import {
  addGear, createState, equipGear, levelUpHero, prestige, rankUpHero, reforgeGearSet, resetHero,
  resetHeroPreview, setHeroStance, summon,
} from "../src/core/game";
import { catchUpHero } from "../src/core/bulk";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";
import { ARCHETYPES, HERO_BUILDS, awakeningTier, heroArchetype, heroFourSet, teamArchetypes } from "../src/core/talents";

describe("Hero Archetypes, Dual Stances & Star Awakenings", () => {
  it("defines an archetype and 2 distinct stances for all 36 heroes", () => {
    expect(HEROES.length).toBe(36);
    for (const h of HEROES) {
      const b = HERO_BUILDS[h.id];
      expect(b, `missing build meta for ${h.id}`).toBeDefined();
      expect(ARCHETYPES[b!.archetype]).toBeDefined();
      expect(b!.stances.length).toBe(2);
      expect(b!.stances[0].effect).not.toBe(b!.stances[1].effect);
      expect(heroArchetype(h.id).id).toBe(b!.archetype);
    }
  });

  it("persists hero stances across save serialize/deserialize and summarizes team archetypes", () => {
    const s = createState(42, 1_000_000);
    expect(setHeroStance(s, "h_yunjie", 1).ok).toBe(true);
    expect(setHeroStance(s, "h_puti", 2).ok).toBe(true);
    expect(s.events!.stats.stanceSwaps).toBe(2);

    const restored = deserialize(serialize(s), 1_000_000)!;
    expect(restored.heroes.h_yunjie!.stance).toBe(1);
    expect(restored.heroes.h_puti!.stance).toBe(2);
    expect(restored.heroes.h_yecha!.stance).toBe(0);

    const arch = teamArchetypes(restored.team);
    expect(arch.length).toBeGreaterThanOrEqual(2);
  });

  it("triggers combat stance mechanics (三連追擊, 聚氣傳功, 護壁反傷) deterministically in Battle", () => {
    const s = createState(7, 0);
    s.heroes.h_puti!.level = 25;
    s.heroes.h_yunjie!.level = 25;
    s.heroes.h_yecha!.level = 25;
    setHeroStance(s, "h_puti", 1);   // tri_strike
    setHeroStance(s, "h_yunjie", 1); // spirit_battery
    setHeroStance(s, "h_yecha", 1);  // kill_frenzy

    const b = new Battle(s, 5, new Rng(11));
    b.runToEnd();
    const marks = b.events.filter((e) => e.kind === "mark").map((e) => e.text);
    expect(marks.some((t) => t?.includes("心法"))).toBe(true);

    // Shield bash grants wave-start shield on wave 1
    setHeroStance(s, "h_yunjie", 2); // shield_bash
    const b2 = new Battle(s, 5, new Rng(11));
    expect(b2.events.some((e) => e.kind === "shield" && e.t === 0)).toBe(true);
  });

  it("activates star-based Awakenings (1★ and 3★) with spirit refund on personal ultimate", () => {
    const s = createState(9, 0);
    s.heroes.h_puti!.level = 40;
    s.heroes.h_puti!.star = 3;
    setHeroStance(s, "h_puti", 1);
    expect(awakeningTier(s.heroes.h_puti)).toBe(2);
    const b = new Battle(s, 10, new Rng(9));
    // Give full spirit so personal ultimate fires right away
    const puti = b.allies.find((a) => a.defId === "h_puti")!;
    puti.spirit = 100;
    puti.skill!.cdUntil = 0;
    b.step(1);
    const marks = b.events.filter((e) => e.kind === "mark").map((e) => e.text);
    expect(marks).toContain("真神覺醒・餘韻");
    expect(puti.spirit).toBeGreaterThanOrEqual(15);
  });

  it("first-ever 10-pull guarantees at least 2 distinct new heroes (anti-dud starter pull)", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = createState(seed, 0);
      const r = summon(s, 10, new Rng(seed));
      expect(r.ok).toBe(true);
      if (r.ok) {
        const newHeroes = r.value.filter((x) => x.isNew).length;
        expect(newHeroes, `seed ${seed} had only ${newHeroes} new heroes`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe("返本歸元 (Exploit-proof Hero Reset)", () => {
  it("refunds exact gold and dew invested through normal leveling and ranking", () => {
    const s = createState(1, 0);
    s.gold = 100_000;
    s.dew = 500;
    const g0 = s.gold, d0 = s.dew;
    levelUpHero(s, "h_puti", 20);
    rankUpHero(s, "h_puti");
    levelUpHero(s, "h_puti", 5);
    expect(s.gold).toBeLessThan(g0);
    expect(s.dew).toBeLessThan(d0);

    const pv = resetHeroPreview(s, "h_puti")!;
    expect(pv.gold).toBe(g0 - s.gold);
    expect(pv.dew).toBe(d0 - s.dew);

    const r = resetHero(s, "h_puti");
    expect(r.ok).toBe(true);
    expect(s.gold).toBe(g0);
    expect(s.dew).toBe(d0);
    expect(s.heroes.h_puti!.level).toBe(1);
    expect(s.heroes.h_puti!.rank).toBe(0);
  });

  it("cannot be exploited with 傳功 (catchUpHero) or 輪迴 (prestige) to mint free gold or dew", () => {
    const s = createState(2, 0);
    s.gold = 500_000;
    s.dew = 2_000;
    // Raise 5 heroes to Lv40 so catchUp target is 40
    for (const id of ["h_yunjie", "h_puti", "h_yecha"]) {
      levelUpHero(s, id, 19);
      rankUpHero(s, id);
      levelUpHero(s, id, 20);
    }
    s.heroes.h_banruo = { level: 1, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 };
    const goldBefore = s.gold, dewBefore = s.dew;
    const cu = catchUpHero(s, "h_banruo");
    expect(cu.ok).toBe(true);
    expect(s.heroes.h_banruo.rank).toBeGreaterThan(0);

    const rr = resetHero(s, "h_banruo");
    expect(rr.ok).toBe(true);
    // Must NEVER gain a single extra gold or dew!
    expect(s.gold).toBeLessThanOrEqual(goldBefore);
    expect(s.dew).toBe(dewBefore);

    // After prestige, heroes are Lv1/Rank0 with 0 invested, so resetHero rejects
    s.cleared = 60; s.maxCleared = 60;
    expect(prestige(s).ok).toBe(true);
    expect(resetHero(s, "h_puti").ok).toBe(false);
  });
});

describe("Gear Set Identity & Reforge", () => {
  it("gives distinct 2pc stat bonuses and 4pc combat identity to 天罡 / 菩提 / 九幽 and supports reforge", () => {
    const tg = setBonuses([
      { uid: 1, set: "tiangang", slot: "weapon", tier: 1, level: 0 },
      { uid: 2, set: "tiangang", slot: "armor", tier: 1, level: 0 },
    ]);
    const pt = setBonuses([
      { uid: 3, set: "puti", slot: "weapon", tier: 1, level: 0 },
      { uid: 4, set: "puti", slot: "armor", tier: 1, level: 0 },
    ]);
    const jy = setBonuses([
      { uid: 5, set: "jiuyou", slot: "weapon", tier: 1, level: 0 },
      { uid: 6, set: "jiuyou", slot: "armor", tier: 1, level: 0 },
    ]);
    expect(tg.crit).toBeGreaterThan(0);
    expect(pt.heal_pct).toBeGreaterThan(0);
    expect(jy.lifesteal).toBeGreaterThan(0);

    const s = createState(5, 0);
    s.gold = 50_000;
    const t0 = { uid: s.nextGearUid++, set: "tiangang", slot: "weapon" as const, tier: 0, level: 0 };
    const t1 = { uid: s.nextGearUid++, set: "tiangang", slot: "weapon" as const, tier: 1, level: 0 };
    addGear(s, t0); addGear(s, t1);
    expect(reforgeGearSet(s, t0.uid, "puti").ok).toBe(false); // Tier 0 refused
    expect(reforgeGearSet(s, t1.uid, "puti").ok).toBe(true);
    expect(t1.set).toBe("puti");

    // Equip full 4pc puti and verify wave-start shield fires
    for (const slot of ["charm", "armor", "ring"] as const) {
      const it = { uid: s.nextGearUid++, set: "puti", slot, tier: 1, level: 0 };
      addGear(s, it);
      equipGear(s, "h_yunjie", it.uid);
    }
    equipGear(s, "h_yunjie", t1.uid);
    expect(heroFourSet(s, "h_yunjie")).toBe("wave_shield");
    const b = new Battle(s, 3, new Rng(1));
    expect(b.events.some((e) => e.kind === "shield" && e.t === 0)).toBe(true);
  });
});
