// 商店 — daily-limited gold sink converting gold into dew, tickets, and gear boxes.
// Prices are expressed in minutes of the player's own idle gold income (`idleRatePerHour`), so they stay relevant across all stages.
import { fmtNum } from "../fmt";
import { B } from "../balance";
import { addGear, dayKey, rollGear } from "../game";
import { idleRatePerHour } from "../formulas";
import type { Rng } from "../rng";
import type { GameState } from "../types";

export interface ShopItem { id: string; name: string; desc: string; minutes: number; limit: number; dew?: number; ticket?: number; gear?: number; extra?: number }
export const SHOP: ShopItem[] = B.shop as ShopItem[];
export const shopById = new Map(SHOP.map((i) => [i.id, i]));
export type ShopResult = { ok: true; lines: string[] } | { ok: false; msg: string };

/** priced and rolled at the CURRENT stage (same basis as the idle-income number the UI shows), so 輪迴 restarts do not leave prices at the old record */
export const shopEq = (s: GameState) => Math.max(1, s.cleared);
export const shopUnlocked = (s: GameState) => s.maxCleared >= 5;
export const itemPrice = (s: GameState, it: ShopItem): number => Math.max(50, Math.floor(idleRatePerHour(s, shopEq(s)).gold / 60 * it.minutes));
/** 仙露包 gives as many minutes of idle 仙露 as it costs minutes of 靈石 (never less than its base): a fixed 12 cost 1.13M on day 3 (eighth playtest) */
export const itemDew = (s: GameState, it: ShopItem): number => (it.dew ? Math.max(it.dew, Math.floor(idleRatePerHour(s, shopEq(s)).dew / 60 * it.minutes)) : 0);
/** a full gear bag smelts what the box gives at once, so 一鍵購買 skips the box then */
const bagFull = (s: GameState) => s.gear.length >= B.gearCap;

/** a new day clears the counters; within one session the clock only moves forward (after a reload the day is clamped like every other daily system) */
export function shopRoll(s: GameState, now: number): void {
  const d = dayKey(now);
  if (d > s.shop.day) s.shop = { day: d, bought: {} };
}
export const boughtToday = (s: GameState, now: number, id: string) => { shopRoll(s, now); return s.shop.bought[id] ?? 0; };
export const leftToday = (s: GameState, now: number, it: ShopItem) => Math.max(0, it.limit - boughtToday(s, now, it.id));
/** price of the next 加購 past today's limit (the 1st extra costs extra x the price, each one after doubles), or null if the item has none or the limit is not used up */
export function extraPrice(s: GameState, now: number, it: ShopItem): number | null {
  if (!it.extra) return null;
  const over = boughtToday(s, now, it.id) - it.limit;
  if (over < 0) return null;
  return Math.floor(itemPrice(s, it) * it.extra * Math.pow(2, over));
}

export function buy(s: GameState, now: number, id: string, rng: Rng, times = 1): ShopResult {
  const it = shopById.get(id);
  if (!it) return { ok: false, msg: "沒有這個商品" };
  if (!shopUnlocked(s)) return { ok: false, msg: "通關第 5 關後開放商店" };
  const n = Math.min(Math.max(1, Math.floor(times)), leftToday(s, now, it));
  if (n <= 0) return buyExtra(s, now, it);
  const price = itemPrice(s, it);
  let done = 0; let gearGot = 0; let smelted = 0;
  for (let i = 0; i < n; i++) {
    if (s.gold < price) break;
    s.gold -= price; done++;
    s.dew += itemDew(s, it); s.ticket += it.ticket ?? 0;
    for (let g = 0; g < (it.gear ?? 0); g++) { smelted += addGear(s, rollGear(s, shopEq(s), rng)); gearGot++; }
  }
  if (!done) return { ok: false, msg: `靈石不足（需要 ${price}）` };
  s.shop.bought[id] = (s.shop.bought[id] ?? 0) + done;
  const gain = [it.dew ? `仙露 +${fmtNum(itemDew(s, it) * done)}` : "", it.ticket ? `天命符 +${it.ticket * done}` : "", gearGot ? `法器 ×${gearGot}` : "", smelted ? `法器已滿，自動分解最弱的 → 靈石 +${fmtNum(smelted)}` : ""].filter(Boolean).join("　");
  return { ok: true, lines: [`購買${it.name} ×${done}（靈石 −${price * done}）`, gain] };
}

/** one 加購 past today's limit, at the doubling price; 一鍵購買 never does this */
function buyExtra(s: GameState, now: number, it: ShopItem): ShopResult {
  const price = extraPrice(s, now, it);
  if (price === null) return { ok: false, msg: `${it.name}今日已售完` };
  if (s.gold < price) return { ok: false, msg: `靈石不足（加購需要 ${price}）` };
  s.gold -= price;
  const dew = itemDew(s, it);
  s.dew += dew; s.ticket += it.ticket ?? 0;
  s.shop.bought[it.id] = (s.shop.bought[it.id] ?? 0) + 1;
  const gain = [dew ? `仙露 +${fmtNum(dew)}` : "", it.ticket ? `天命符 +${it.ticket}` : ""].filter(Boolean).join("　");
  return { ok: true, lines: [`加購${it.name}（靈石 −${price}）`, gain] };
}

/** 一鍵購買: every item, as many as today's limits and the gold allow, cheapest-per-benefit order is the list order (dew first) */
export function buyAll(s: GameState, now: number, rng: Rng): ShopResult {
  const lines: string[] = [];
  for (const it of SHOP) {
    const left = leftToday(s, now, it);
    if (!left || (it.gear && bagFull(s))) continue;
    const r = buy(s, now, it.id, rng, left);
    if (r.ok) lines.push(...r.lines);
  }
  return lines.length ? { ok: true, lines } : { ok: false, msg: "沒有可買的商品（已售完或靈石不足）" };
}
