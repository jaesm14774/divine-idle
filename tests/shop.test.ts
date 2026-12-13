import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { createState, prestige } from "../src/core/game";
import { GEAR } from "../src/core/data";
const B_SET = GEAR.sets[0]!.id;
import { Rng } from "../src/core/rng";
import { deserialize, normalize, serialize } from "../src/core/save";
import { SHOP, buy, buyAll, extraPrice, itemDew, itemPrice, leftToday, shopById, shopUnlocked } from "../src/core/modes/shop";

const DAY = 86_400_000;
const rich = () => { const s = createState(1, 10 * DAY); s.maxCleared = 40; s.cleared = 40; s.gold = 1e9; return s; };

describe("商店", () => {
  it("is closed before stage 5 and costs nothing then", () => {
    const s = createState(1, 10 * DAY); s.gold = 1e6;
    expect(shopUnlocked(s)).toBe(false);
    expect(buy(s, 10 * DAY, "s_dew", new Rng(1)).ok).toBe(false);
    expect(s.gold).toBe(1e6);
  });
  it("sells dew, tickets and gear, respects the daily limit, and refuses when gold is short", () => {
    const s = rich(); const dew = s.dew, tk = s.ticket, gear = s.gear.length, gold = s.gold;
    const it = SHOP[0]!;
    expect(buy(s, 10 * DAY, "s_dew", new Rng(1), 99).ok).toBe(true); // clamped to the limit
    expect(s.dew).toBe(dew + itemDew(s, it) * it.limit);
    expect(leftToday(s, 10 * DAY, it)).toBe(0);
    expect(buy(s, 10 * DAY, "s_dew", new Rng(1)).ok).toBe(false);
    expect(buy(s, 10 * DAY, "s_ticket", new Rng(1)).ok).toBe(true);
    expect(s.ticket).toBe(tk + 1);
    expect(buy(s, 10 * DAY, "s_gear", new Rng(1), 2).ok).toBe(true);
    expect(s.gear.length).toBe(gear + 2);
    expect(s.gold).toBeLessThan(gold);
    const poor = rich(); poor.gold = 0;
    expect(buy(poor, 10 * DAY, "s_dew", new Rng(1)).ok).toBe(false);
    expect(buy(poor, 10 * DAY, "nope", new Rng(1)).ok).toBe(false);
  });
  it("a partial purchase buys only what the gold covers", () => {
    const s = rich(); const price = itemPrice(s, SHOP[0]!); s.gold = price * 2 + 1;
    const r = buy(s, 10 * DAY, "s_dew", new Rng(1), 5);
    expect(r.ok).toBe(true);
    expect(s.shop.bought.s_dew).toBe(2);
  });
  it("prices follow the player's idle income, so they grow with progress", () => {
    const a = rich(), b = rich(); b.maxCleared = 150; b.cleared = 150;
    expect(itemPrice(b, SHOP[0]!)).toBeGreaterThan(itemPrice(a, SHOP[0]!));
  });
  it("a new day restores the limits; turning the clock back does not", () => {
    const s = rich();
    buyAll(s, 10 * DAY, new Rng(1));
    for (const it of SHOP) expect(leftToday(s, 10 * DAY, it)).toBe(0);
    expect(leftToday(s, 9 * DAY, SHOP[0]!)).toBe(0);
    expect(leftToday(s, 11 * DAY, SHOP[0]!)).toBe(SHOP[0]!.limit);
    expect(s.shop.day).toBe(11);
  });
  it("User with spare gold can buy more 天命符 past the daily limit, each extra twice the last; 一鍵購買 never does", () => {
    const s = rich(); const it = shopById.get("s_ticket")!; const base = itemPrice(s, it);
    buyAll(s, 10 * DAY, new Rng(1));
    expect(s.shop.bought.s_ticket).toBe(it.limit);
    expect(extraPrice(s, 10 * DAY, shopById.get("s_dew")!)).toBeNull();
    const p1 = extraPrice(s, 10 * DAY, it)!;
    expect(p1).toBe(Math.floor(base * it.extra!));
    const tk = s.ticket, gold = s.gold;
    expect(buy(s, 10 * DAY, "s_ticket", new Rng(1)).ok).toBe(true);
    expect(s.ticket).toBe(tk + 1);
    expect(s.gold).toBe(gold - p1);
    expect(extraPrice(s, 10 * DAY, it)).toBe(Math.floor(base * it.extra! * 2));
    // the count survives a reload, so the price keeps doubling
    const back = deserialize(serialize(s), 10 * DAY);
    expect(back!.shop.bought.s_ticket).toBe(it.limit + 1);
    // short of gold: refused, nothing taken
    s.gold = 0;
    expect(buy(s, 10 * DAY, "s_ticket", new Rng(1)).ok).toBe(false);
    expect(s.shop.bought.s_ticket).toBe(it.limit + 1);
    // a new day starts at the normal price again
    expect(leftToday(s, 11 * DAY, it)).toBe(it.limit);
  });
  it("一鍵購買 buys everything affordable in one go and says so when nothing is left", () => {
    const s = rich();
    const r = buyAll(s, 10 * DAY, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.shop.bought.s_gear).toBe(B.shop[2]!.limit);
    expect(buyAll(s, 10 * DAY, new Rng(1)).ok).toBe(false);
  });
  it("prices and gear follow the current stage, not the record, so a fresh 輪迴 is not priced at the old peak", () => {
    const a = rich(); a.maxCleared = 150; a.cleared = 150;
    const b = rich(); b.maxCleared = 150; b.cleared = 12;
    expect(itemPrice(b, SHOP[0]!)).toBeLessThan(itemPrice(a, SHOP[0]!));
  });
  it("prestige keeps today's purchase counters so 輪迴 cannot refill the shop", () => {
    const s = rich(); s.cleared = 100; s.maxCleared = 100;
    buy(s, 10 * DAY, "s_dew", new Rng(1), 2);
    expect(prestige(s).ok).toBe(true);
    expect(s.shop.bought.s_dew).toBe(2);
  });
  it("with a full gear bag the box still works and the auto-smelt gold is reported", () => {
    const s = rich();
    while (s.gear.length < B.gearCap) s.gear.push({ uid: s.nextGearUid++, set: B_SET, slot: "weapon", tier: 0, level: 0 });
    const r = buy(s, 10 * DAY, "s_gear", new Rng(1), 1);
    expect(r.ok).toBe(true);
    expect(s.gear.length).toBe(B.gearCap);
    if (r.ok) expect(r.lines.join("")).toMatch(/自動分解/);
  });
  it("a partial 一鍵購買 spends only what the gold reaches and never goes negative", () => {
    const s = rich(); s.gold = itemPrice(s, SHOP[0]!) * 2 + 5;
    const r = buyAll(s, 10 * DAY, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.gold).toBeGreaterThanOrEqual(0);
    expect(s.shop.bought.s_dew).toBe(2);
  });
  it("a version 7 save loads with an empty shop row, and hostile rows are cleaned", () => {
    const base = createState(1, 10 * DAY);
    const v7 = JSON.parse(serialize(base)); delete v7.shop; v7.version = 7;
    const back = deserialize(JSON.stringify(v7), 10 * DAY)!;
    expect(back.version).toBe(11);
    expect(back.shop).toEqual({ day: 10, bought: {} });
    const h = JSON.parse(serialize(base));
    h.shop = { day: 9e9, bought: { s_dew: 99, s_gear: -3, hax: 5, s_ticket: "2" } };
    const n = normalize(h, 10 * DAY);
    expect(n.shop.day).toBe(10);
    expect(n.shop.bought).toEqual({ s_dew: B.shop[0]!.limit, s_ticket: 2 }); // numeric strings are coerced like the bestiary
    h.shop = "boom"; expect(normalize(h, 10 * DAY).shop.bought).toEqual({});
    h.shop = { day: 10, bought: [1] }; expect(normalize(h, 10 * DAY).shop.bought).toEqual({});
  });
});
