// 儲值 (simulated): receipts, first-purchase double, cards, VIP perks, battle pass, one-hour offers, rate-up banner, save hygiene.
import { describe, expect, it } from "vitest";
import { createState, quickClaimsLeft } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";
import {
  BANNER, JADE_COST, LIFE, MONTH, OFFER_MS, PACKS, PASS, addPassXp, bannerPull, buyExtra, checkOffers, claimCards, claimFirstGift,
  claimPass, claimVip, featured, focusOf, jadeToTicket, liveOffers, passLevel, perks, purchase, setFocus, vipLevel,
} from "../src/core/premium";
import { claimTask } from "../src/core/modes/daily";
import { offlineCapHours } from "../src/core/formulas";
import { B } from "../src/core/balance";

const DAY = 86_400_000;
const NOW = 30 * DAY + 1000;
const fresh = () => createState(3, NOW);

describe("simulated purchase", () => {
  it("writes a receipt, then grants; the first buy of each pack is doubled, the second is not", () => {
    const s = fresh();
    const r1 = purchase(s, "p300", NOW);
    expect(r1.ok).toBe(true);
    expect(s.premium.jade).toBe(680 * 2);
    expect(s.premium.receipts[0]).toMatchObject({ pack: "p300", nt: 300 });
    purchase(s, "p300", NOW);
    expect(s.premium.jade).toBe(680 * 3);
    expect(s.premium.paid).toBe(600);
    expect(s.premium.receipts.length).toBe(2);
  });

  it("an unknown product is refused and nothing is recorded", () => {
    const s = fresh();
    expect(purchase(s, "p999999", NOW).ok).toBe(false);
    expect(s.premium.receipts.length).toBe(0);
    expect(s.premium.paid).toBe(0);
  });

  it("the first-recharge gift unlocks with any purchase and can be claimed once", () => {
    const s = fresh();
    expect(claimFirstGift(s).ok).toBe(false);
    purchase(s, "p30", NOW);
    expect(claimFirstGift(s).ok).toBe(true);
    expect(s.heroes["h_chiyan"]).toBeDefined();
    expect(claimFirstGift(s).ok).toBe(false);
  });

  it("every pack lists a positive price and jade", () => { for (const p of PACKS) { expect(p.nt).toBeGreaterThan(0); expect(p.jade).toBeGreaterThan(0); } });
});

describe("cards and VIP", () => {
  it("月卡: jade now, then once per day for 30 days, then it stops", () => {
    const s = fresh();
    purchase(s, MONTH.id, NOW);
    expect(s.premium.jade).toBe(MONTH.now);
    expect(claimCards(s, NOW).ok).toBe(true);
    expect(claimCards(s, NOW).ok).toBe(false);
    expect(claimCards(s, NOW + DAY).ok).toBe(true);
    expect(claimCards(s, NOW + 29 * DAY).ok).toBe(true);
    expect(claimCards(s, NOW + 30 * DAY).ok).toBe(false);
  });

  it("終身卡 can be bought once and adds offline hours, a patrol and ×4 speed", () => {
    const s = fresh();
    const cap0 = offlineCapHours(s); const q0 = quickClaimsLeft(s, NOW);
    expect(purchase(s, LIFE.id, NOW).ok).toBe(true);
    expect(purchase(s, LIFE.id, NOW).ok).toBe(false);
    expect(perks(s).speed4).toBe(true);
    expect(offlineCapHours(s)).toBeGreaterThan(cap0);
    expect(quickClaimsLeft(s, NOW)).toBe(q0 + 2); // lifetime +1, and the 990 paid also reaches VIP 3 (+1)
  });

  it("VIP level follows the simulated amount; each level gift is claimable once and not above the level", () => {
    const s = fresh();
    expect(vipLevel(s)).toBe(0);
    purchase(s, "p990", NOW);
    expect(vipLevel(s)).toBe(3);
    expect(claimVip(s, 3).ok).toBe(true);
    expect(claimVip(s, 3).ok).toBe(false);
    expect(claimVip(s, 4).ok).toBe(false);
  });
});

describe("天命令 battle pass", () => {
  it("daily task points become pass XP; free rewards are claimable, premium ones only after buying (retroactively)", () => {
    const s = fresh();
    s.daily.progress["kill"] = 999;
    claimTask(s, "kill");
    expect(s.premium.pass.xp).toBe(B.daily.tasks.find((t) => t.id === "kill")!.pts);
    addPassXp(s, 300);
    const lv = passLevel(s);
    expect(lv).toBeGreaterThanOrEqual(3);
    expect(claimPass(s).ok).toBe(true);
    expect(s.premium.pass.free.length).toBe(lv);
    expect(s.premium.pass.prem.length).toBe(0);
    expect(claimPass(s).ok).toBe(false);
    purchase(s, PASS.id, NOW);
    expect(claimPass(s).ok).toBe(true);
    expect(s.premium.pass.prem.length).toBe(lv);
  });

  it("a new season resets the track", () => {
    const s = fresh(); addPassXp(s, 500); purchase(s, PASS.id, NOW);
    const later = deserialize(serialize(s), NOW + PASS.seasonDays * DAY)!;
    // rollDays runs inside the session; call it directly here
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return import("../src/core/modes/daily").then(({ rollDays }) => {
      rollDays(later, NOW + PASS.seasonDays * DAY);
      expect(later.premium.pass.xp).toBe(0);
      expect(later.premium.pass.paid).toBe(false);
    });
  });
});

describe("限時禮包 one-hour offers", () => {
  it("three losses in a row trigger 破關助力包 once; it expires after an hour; buying it grants and closes it", () => {
    const s = fresh(); s.maxCleared = 30;
    s.premium.loseStreak = 3;
    const got = checkOffers(s, NOW);
    expect(got.map((o) => o.id)).toContain("o_stuck");
    expect(checkOffers(s, NOW).length).toBe(0);
    expect(liveOffers(s, NOW + OFFER_MS - 1).length).toBe(1);
    expect(liveOffers(s, NOW + OFFER_MS + 1).length).toBe(0);
    const dew = s.dew;
    expect(purchase(s, "o_stuck", NOW + 1000).ok).toBe(true);
    expect(s.dew).toBeGreaterThan(dew);
    expect(purchase(s, "o_stuck", NOW + 2000).ok).toBe(false);
  });

  it("an expired offer cannot be bought", () => {
    const s = fresh(); s.maxCleared = 30; s.premium.loseStreak = 3; expect(checkOffers(s, NOW).length).toBe(1);
    expect(purchase(s, "o_stuck", NOW + OFFER_MS + 5).ok).toBe(false);
  });
});

describe("仙玉 sinks", () => {
  it("jade buys 天命符 and extra entries (capped per day)", () => {
    const s = fresh(); s.premium.jade = 5000;
    expect(jadeToTicket(s, 10).ok).toBe(true);
    expect(s.premium.jade).toBe(5000 - JADE_COST.ticket10);
    const q0 = quickClaimsLeft(s, NOW);
    expect(buyExtra(s, "quick", NOW).ok).toBe(true);
    expect(quickClaimsLeft(s, NOW)).toBe(q0 + 1);
    buyExtra(s, "quick", NOW); buyExtra(s, "quick", NOW);
    expect(buyExtra(s, "quick", NOW).ok).toBe(false);
  });

  it("限定祈願: two featured SSRs rotate every 3 days; focus can only be a featured one; 70 pulls guarantee the focus", () => {
    const s = fresh();
    const f = featured(NOW);
    expect(f.length).toBe(2);
    expect(featured(NOW + BANNER.rotateDays * DAY)).not.toEqual(f);
    expect(setFocus(s, "h_yunjie", NOW).ok).toBe(false);
    expect(setFocus(s, f[1]!, NOW).ok).toBe(true);
    expect(focusOf(s, NOW)).toBe(f[1]);
    s.premium.jade = JADE_COST.banner10 * 7;
    const all = [];
    for (let i = 0; i < 7; i++) { const r = bannerPull(s, 10, new Rng(1000 + i), NOW); if (!r.ok) throw new Error(r.msg); all.push(...r.value); }
    expect(all.some((p) => p.focus && p.heroId === f[1])).toBe(true);
    expect(s.premium.banner.pity).toBeLessThan(BANNER.pity);
  });

  it("not enough jade: the banner refuses and nothing is spent", () => {
    const s = fresh(); s.premium.jade = 10;
    expect(bannerPull(s, 1, new Rng(1), NOW).ok).toBe(false);
    expect(s.premium.jade).toBe(10);
  });
});

describe("season change", () => {
  it("earned pass rewards are claimed automatically before the season resets", async () => {
    const { rollDays } = await import("../src/core/modes/daily");
    const s = fresh(); purchase(s, PASS.id, NOW); addPassXp(s, 500);
    const jade = s.premium.jade;
    rollDays(s, NOW + PASS.seasonDays * DAY);
    expect(s.premium.jade).toBeGreaterThan(jade);
    expect(s.premium.pass.xp).toBe(0);
  });
});

describe("save hygiene", () => {
  it("receipts are rebuilt: the price comes from the catalogue and markup cannot get in", () => {
    const s = fresh(); purchase(s, "p30", NOW);
    const raw = JSON.parse(serialize(s));
    raw.premium.receipts[0].nt = "<img src=x onerror=alert(1)>"; raw.premium.receipts[0].id = "<b>";
    const back = deserialize(JSON.stringify(raw), NOW)!;
    expect(back.premium.receipts[0]!.nt).toBe(30);
    expect(typeof back.premium.receipts[0]!.id).toBe("number");
  });

  it("hostile premium values are clamped; claims above the level are dropped; paid never goes below its receipts", () => {
    const s = fresh(); purchase(s, "p300", NOW);
    const raw = JSON.parse(serialize(s));
    raw.premium.jade = -5; raw.premium.paid = 0; raw.premium.vipClaimed = [1, 2, 9]; raw.premium.pass.free = [1, 2, 3, 30]; raw.premium.banner.focus = "h_nobody";
    const back = deserialize(JSON.stringify(raw), NOW)!;
    expect(back.premium.jade).toBe(0);
    expect(back.premium.paid).toBe(300);
    expect(back.premium.vipClaimed).toEqual([1, 2]);
    expect(back.premium.pass.free).toEqual([]);
    expect(back.premium.banner.focus).toBeNull();
  });
});
