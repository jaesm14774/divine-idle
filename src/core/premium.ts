// 儲值・仙玉・月卡／終身卡・VIP・天命令（戰令）・限時禮包・限定祈願.
// EVERYTHING HERE IS A LOCAL SIMULATION: no payment SDK, no network call, no real money ever moves.
// Design structure:
//  - purchase() separates receipt creation from item grant (writes receipt first, then grants from pack id).
//  - one-hour limited milestone offers triggered by gameplay events.
//  - rate-up banner with selectable focus hero and pity guarantee.
//  - dual-track seasonal pass (free + premium) with level rewards.
// NOTE: must not import ./game (game.ts imports from here).
import { fmtNum } from "./fmt";
import { B } from "./balance";
import { HEROES, heroById } from "./data";
import type { Rng } from "./rng";
import type { GameState, PremiumState } from "./types";
import { track } from "./modes/daily";
import { convertOverflow } from "./game";

export type PResult<T = unknown> = { ok: true; value: T } | { ok: false; msg: string };
const ok = <T>(value: T): PResult<T> => ({ ok: true, value });
const fail = (msg: string): PResult<never> => ({ ok: false, msg });
const dayOf = (now: number) => Math.floor(now / 86_400_000);

export const SIM_NOTICE = "本機模擬儲值：不連線、不扣款，只是體驗付費系統的設計。";

// ---------------------------------------------------------------- catalogue
export interface Pack { id: string; name: string; nt: number; jade: number; tag?: string }
export const PACKS: Pack[] = [
  { id: "p30", name: "一捧仙玉", nt: 30, jade: 60 },
  { id: "p150", name: "一袋仙玉", nt: 150, jade: 320 },
  { id: "p300", name: "一匣仙玉", nt: 300, jade: 680, tag: "熱門" },
  { id: "p990", name: "一箱仙玉", nt: 990, jade: 2300 },
  { id: "p1990", name: "一庫仙玉", nt: 1990, jade: 4800 },
  { id: "p3290", name: "仙玉寶山", nt: 3290, jade: 8200, tag: "最划算" },
];
export const MONTH = { id: "month", name: "月卡・仙祿", nt: 150, now: 300, daily: 100, days: 30 } as const;
export const LIFE = { id: "life", name: "終身卡・長生籙", nt: 990, now: 980, daily: 60 } as const;
export const PASS = { id: "pass", name: "天命令・進階", nt: 300, seasonDays: 14, levels: 30, xpPer: 100 } as const;

import { VIP_AT, VIP_PERKS, extraBought, perks, vipLevel, type Perks } from "./vip";
export { VIP_AT, VIP_PERKS, extraBought, perks, vipLevel, type Perks };
export const vipGift = (lv: number) => ({ jade: 60 * lv, ticket: 2 * lv });

export interface Offer { id: string; name: string; nt: number; why: string; jade: number; ticket: number; dew: number; goldMin: number }
/** one-hour limited gifts and what triggers them (each trigger fires once per save) */
export const OFFERS: Offer[] = [
  { id: "o_boss", name: "初遇魔王禮", nt: 30, why: "第一次走到章節魔王關", jade: 60, ticket: 10, dew: 300, goldMin: 0 },
  { id: "o_stuck", name: "破關助力包", nt: 90, why: "推關連續失敗 3 次", jade: 0, ticket: 5, dew: 800, goldMin: 120 },
  { id: "o_gacha", name: "祈願慰問禮", nt: 150, why: "50 抽未出 SSR", jade: 150, ticket: 20, dew: 0, goldMin: 0 },
  { id: "o_rift", name: "秘境凱旋禮", nt: 60, why: "第一次擊敗秘境之主", jade: 200, ticket: 5, dew: 200, goldMin: 0 },
  { id: "o_ch2", name: "新章啟程禮", nt: 300, why: "通關第一章", jade: 300, ticket: 30, dew: 1000, goldMin: 240 },
];
export const OFFER_MS = 3_600_000;

/** 成長基金 (原創): bought once; each tier pays when the campaign reaches its stage (it never expires) */
export const FUND = { id: "fund", name: "成長基金", nt: 490, tiers: [
  { stage: 10, jade: 300 }, { stage: 30, jade: 500 }, { stage: 60, jade: 700 }, { stage: 100, jade: 900 },
  { stage: 150, jade: 1200 }, { stage: 200, jade: 1500 }, { stage: 300, jade: 2000 },
] } as const;
/** 每日特惠 (原創): three small packs, each once a day, plus a free gift */
export interface Deal { id: string; name: string; nt: number; jade: number; ticket: number; goldMin: number }
export const DEALS: Deal[] = [
  { id: "d30", name: "晨露小禮", nt: 30, jade: 80, ticket: 2, goldMin: 30 },
  { id: "d90", name: "午時靈匣", nt: 90, jade: 260, ticket: 6, goldMin: 60 },
  { id: "d170", name: "子夜寶函", nt: 170, jade: 520, ticket: 12, goldMin: 120 },
];
export const DAILY_FREE = { jade: 10, goldMin: 10 } as const;
/** 累積儲值獎勵 (原創): one-time gifts at lifetime simulated-spend thresholds (NT$) */
export const SPEND = [
  { nt: 100, jade: 100, ticket: 3 }, { nt: 500, jade: 300, ticket: 10 }, { nt: 1000, jade: 600, ticket: 20 },
  { nt: 3000, jade: 1500, ticket: 40 }, { nt: 6000, jade: 3000, ticket: 60 }, { nt: 10000, jade: 5000, ticket: 100 },
] as const;
/** 洞天令 (原創): 30 days of one more 靈童, one more 護山陣 and two more raids a day (src/core/modes/domain.ts reads `domainUntil`) */
export const DPASS = { id: "dpass", name: "洞天令", nt: 150, days: 30, now: 150 } as const;
/** 爭鋒戰令 (save v11, 原創): per 3-day war season: +50% season rewards, +1 daily scout, instant jade (never adds combat stats) */
export const WPASS = { id: "wpass", name: "爭鋒戰令", nt: 150, now: 150 } as const;
/** 宗門旗號 (save v11, 原創): pure cosmetic banners for 三界爭鋒 map (bought with jade, no combat stats) */
export const WAR_BANNERS = [
  { id: "gold", name: "玄金龍旗", color: "#f6c95f", cost: 0 },
  { id: "jade", name: "青玉鶴旗", color: "#5ce1c6", cost: 180 },
  { id: "crimson", name: "朱雀炎旗", color: "#ff725c", cost: 180 },
  { id: "violet", name: "紫微星旗", color: "#b78bff", cost: 260 },
] as const;

export const JADE_COST = { ticket: 150, ticket10: 1350, banner: 160, banner10: 1500 } as const;
export const EXTRA = { rift: { cost: 120, max: 2 }, wb: { cost: 60, max: 2 }, quick: { cost: 50, max: 3 } } as const;

// ---------------------------------------------------------------- state helpers
export function defaultPremium(now: number): PremiumState {
  return {
    jade: 0, paid: 0, firstDouble: [], firstGift: 0, monthUntil: -1, monthClaimDay: -1, lifetime: false, lifeClaimDay: -1,
    vipClaimed: [], receipts: [], nextReceipt: 1, offers: [], offerSeen: [], loseStreak: 0,
    pass: { season: seasonOf(now), xp: 0, paid: false, free: [], prem: [] },
    banner: { focus: null, pity: 0, total: 0 },
    buys: { day: dayOf(now), rift: 0, wb: 0, quick: 0 },
    fund: { bought: false, claimed: [] }, deals: { day: dayOf(now), bought: [], free: false }, spendClaimed: [], domainUntil: -1,
    warPassSeason: 0, warBanner: "gold", warBanners: ["gold"],
  };
}
export const seasonOf = (now: number) => Math.floor(dayOf(now) / PASS.seasonDays);

export const monthActive = (s: GameState, now: number) => s.premium.monthUntil >= dayOf(now);

/** move the premium day counters forward (called with the other daily resets) */
export function rollPremium(s: GameState, now: number): void {
  const p = s.premium, today = dayOf(now);
  if (today > p.buys.day) p.buys = { day: today, rift: 0, wb: 0, quick: 0 };
  if (today > p.deals.day) p.deals = { day: today, bought: [], free: false };
  const season = seasonOf(now);
  if (season > p.pass.season) {
    // rewards already earned are never lost at the season change: they are claimed for the player first
    claimPass(s);
    p.pass = { season, xp: 0, paid: false, free: [], prem: [] };
  }
  p.offers = p.offers.filter((o) => !o.bought && o.until > now);
}

// ---------------------------------------------------------------- simulated purchase
interface Grant { jade?: number; ticket?: number; dew?: number; gold?: number }
function apply(s: GameState, g: Grant): string[] {
  const l: string[] = [];
  if (g.jade) { s.premium.jade += g.jade; l.push(`仙玉 +${g.jade}`); }
  if (g.ticket) { s.ticket += g.ticket; l.push(`天命符 +${g.ticket}`); }
  if (g.dew) { s.dew += g.dew; l.push(`仙露 +${fmtNum(g.dew)}`); }
  if (g.gold) { s.gold += g.gold; l.push(`靈石 +${fmtNum(g.gold)}`); }
  return l;
}

/** what one minute of idle income is worth here (offer gold scales with progress) */
const goldPerMin = (s: GameState) => Math.floor((B.goldPerKill(Math.max(1, s.cleared)) * 60 * 30) / 60);

/** price of any purchasable id (packs, cards, pass, offers) */
export function priceOf(id: string): number | null {
  const p = PACKS.find((x) => x.id === id); if (p) return p.nt;
  if (id === MONTH.id) return MONTH.nt;
  if (id === LIFE.id) return LIFE.nt;
  if (id === PASS.id) return PASS.nt;
  const o = OFFERS.find((x) => x.id === id); if (o) return o.nt;
  if (id === FUND.id) return FUND.nt;
  if (id === DPASS.id) return DPASS.nt;
  if (id === WPASS.id) return WPASS.nt;
  const d = DEALS.find((x) => x.id === id); if (d) return d.nt;
  return null;
}

/** check a purchase is allowed before a receipt is written */
function canBuy(s: GameState, id: string, now: number): string | null {
  if (priceOf(id) == null) return "沒有這個商品";
  if (id === LIFE.id && s.premium.lifetime) return "已擁有終身卡";
  if (id === PASS.id && s.premium.pass.paid) return "本季天命令已進階";
  if (id === MONTH.id && s.premium.monthUntil - dayOf(now) > 150) return "月卡最多預存 180 天";
  if (id === FUND.id && s.premium.fund.bought) return "已購買成長基金";
  if (id === DPASS.id && s.premium.domainUntil - dayOf(now) > 150) return "洞天令最多預存 180 天";
  if (id === WPASS.id && (s.premium.warPassSeason ?? 0) === Math.floor(dayOf(now) / 3) + 1) return "本季爭鋒戰令已開啟";
  if (DEALS.some((x) => x.id === id)) { rollPremium(s, now); if (s.premium.deals.bought.includes(id)) return "今天已經買過這份特惠"; }
  const o = OFFERS.find((x) => x.id === id);
  if (o) { const live = s.premium.offers.find((x) => x.id === id); if (!live || live.bought || live.until <= now) return "禮包已過期"; }
  return null;
}

/**
 * Simulated purchase. Step 1 writes a receipt (what an online build gets back from the store),
 * step 2 grants from the receipt's pack id. No payment happens anywhere.
 */
export function purchase(s: GameState, id: string, now: number): PResult<{ receipt: number; lines: string[] }> {
  const why = canBuy(s, id, now);
  if (why) return fail(why);
  const p = s.premium;
  const nt = priceOf(id) as number;
  const receipt = p.nextReceipt++;
  p.receipts.unshift({ id: receipt, pack: id, nt, at: now });
  p.receipts.length = Math.min(p.receipts.length, 20);
  return ok({ receipt, lines: grantReceipt(s, receipt, now) });
}

function grantReceipt(s: GameState, receipt: number, now: number): string[] {
  const p = s.premium;
  const r = p.receipts.find((x) => x.id === receipt);
  if (!r) return [];
  const before = vipLevel(s);
  p.paid += r.nt;
  if (p.firstGift === 0) p.firstGift = 1;
  const lines: string[] = [];
  const pack = PACKS.find((x) => x.id === r.pack);
  if (pack) {
    const dbl = !p.firstDouble.includes(pack.id);
    if (dbl) p.firstDouble.push(pack.id);
    lines.push(...apply(s, { jade: pack.jade * (dbl ? 2 : 1) }));
    if (dbl) lines.push("首儲雙倍！");
  } else if (r.pack === MONTH.id) {
    const today = dayOf(now);
    p.monthUntil = Math.max(p.monthUntil, today - 1) + MONTH.days;
    lines.push(...apply(s, { jade: MONTH.now }), `月卡有效至第 ${p.monthUntil - today + 1} 天，每天可領 ${MONTH.daily} 仙玉`);
  } else if (r.pack === LIFE.id) {
    p.lifetime = true;
    lines.push(...apply(s, { jade: LIFE.now }), `終身特權：戰鬥 ×4 速、離線 +2 小時、巡遊 +1、每天 ${LIFE.daily} 仙玉`);
  } else if (r.pack === PASS.id) {
    p.pass.paid = true;
    lines.push("天命令進階已開啟：已達成的進階獎勵可以立即領取");
  } else if (r.pack === FUND.id) {
    p.fund.bought = true;
    lines.push(`成長基金已開啟：主線每到一個里程就能領仙玉（共 ${FUND.tiers.reduce((a, t) => a + t.jade, 0)}），已達成的可以立即領取`);
  } else if (r.pack === DPASS.id) {
    const today = dayOf(now);
    p.domainUntil = Math.max(p.domainUntil, today - 1) + DPASS.days;
    lines.push(...apply(s, { jade: DPASS.now }), `洞天令有效 ${p.domainUntil - today + 1} 天：靈童 +1、護山陣每日 +1、搶奪每日 +2`);
  } else if (r.pack === WPASS.id) {
    const ws = Math.floor(dayOf(now) / 3) + 1;
    p.warPassSeason = ws;
    lines.push(...apply(s, { jade: WPASS.now }), `第 ${ws} 季爭鋒戰令已開啟：賽季結算獎勵 +50%、每日斥候令 +1`);
  } else if (DEALS.some((x) => x.id === r.pack)) {
    const d = DEALS.find((x) => x.id === r.pack) as Deal;
    p.deals.bought.push(d.id);
    lines.push(...apply(s, { jade: d.jade, ticket: d.ticket, gold: goldPerMin(s) * d.goldMin }));
  } else {
    const o = OFFERS.find((x) => x.id === r.pack);
    const live = p.offers.find((x) => x.id === r.pack);
    if (o && live) { live.bought = true; lines.push(...apply(s, { jade: o.jade, ticket: o.ticket, dew: o.dew, gold: goldPerMin(s) * o.goldMin })); }
  }
  const after = vipLevel(s);
  if (after > before) lines.push(`VIP 提升到 ${after} 級！`);
  return lines;
}

// ---------------------------------------------------------------- daily claims
export function claimFirstGift(s: GameState): PResult<string[]> {
  if (s.premium.firstGift !== 1) return fail(s.premium.firstGift === 2 ? "已領取" : "任意儲值一次即可領取");
  s.premium.firstGift = 2;
  // the first-recharge gift: a new SSR of your choice is the classic hook; here it is a fixed one so the gift stays simple
  const id = "h_chiyan";
  const lines = apply(s, { ticket: 10, dew: 500 });
  const h = s.heroes[id];
  if (!h) { s.heroes[id] = { level: 1, star: 0, rank: 0, shards: 0 }; lines.unshift(`獲得 SSR 神明「${heroById.get(id)?.name ?? id}」`); }
  else { h.shards += 40; lines.unshift(`${heroById.get(id)?.name ?? id} 碎片 +40`); }
  return ok(lines);
}

export function claimCards(s: GameState, now: number): PResult<string[]> {
  const p = s.premium, today = dayOf(now);
  const lines: string[] = [];
  if (monthActive(s, now) && p.monthClaimDay < today) { p.monthClaimDay = today; lines.push(`月卡：${apply(s, { jade: MONTH.daily }).join("")}`); }
  if (p.lifetime && p.lifeClaimDay < today) { p.lifeClaimDay = today; lines.push(`終身卡：${apply(s, { jade: LIFE.daily }).join("")}`); }
  return lines.length ? ok(lines) : fail("今日沒有可領的卡片獎勵");
}
export const cardsReady = (s: GameState, now: number) =>
  (monthActive(s, now) && s.premium.monthClaimDay < dayOf(now)) || (s.premium.lifetime && s.premium.lifeClaimDay < dayOf(now));

export function claimVip(s: GameState, lv: number): PResult<string[]> {
  if (!Number.isInteger(lv) || lv < 1 || lv >= VIP_AT.length) return fail("沒有這個等級");
  if (vipLevel(s) < lv) return fail("VIP 等級不足");
  if (s.premium.vipClaimed.includes(lv)) return fail("已領取");
  s.premium.vipClaimed.push(lv);
  return ok(apply(s, vipGift(lv)));
}

// ---------------------------------------------------------------- 成長基金 / 累積儲值 / 每日免費禮
export const fundReady = (s: GameState) => s.premium.fund.bought && FUND.tiers.some((t) => s.maxCleared >= t.stage && !s.premium.fund.claimed.includes(t.stage));
export function claimFund(s: GameState): PResult<string[]> {
  if (!s.premium.fund.bought) return fail("尚未購買成長基金");
  const lines: string[] = [];
  for (const t of FUND.tiers) if (s.maxCleared >= t.stage && !s.premium.fund.claimed.includes(t.stage)) { s.premium.fund.claimed.push(t.stage); lines.push(...apply(s, { jade: t.jade })); }
  return lines.length ? ok(merge(lines)) : fail("還沒有達成新的里程");
}
export const spendReady = (s: GameState) => SPEND.some((t) => s.premium.paid >= t.nt && !s.premium.spendClaimed.includes(t.nt));
export function claimSpend(s: GameState): PResult<string[]> {
  const lines: string[] = [];
  for (const t of SPEND) if (s.premium.paid >= t.nt && !s.premium.spendClaimed.includes(t.nt)) { s.premium.spendClaimed.push(t.nt); lines.push(...apply(s, { jade: t.jade, ticket: t.ticket })); }
  return lines.length ? ok(merge(lines)) : fail("還沒有達成新的累積門檻");
}
export const freeReady = (s: GameState, now: number) => !(s.premium.deals.day >= dayOf(now) && s.premium.deals.free);
export function claimDailyFree(s: GameState, now: number): PResult<string[]> {
  rollPremium(s, now);
  if (s.premium.deals.free) return fail("今天的免費禮已領取");
  s.premium.deals.free = true;
  return ok(apply(s, { jade: DAILY_FREE.jade, gold: goldPerMin(s) * DAILY_FREE.goldMin }));
}
export const domainPassDays = (s: GameState, now: number) => Math.max(0, s.premium.domainUntil - dayOf(now) + 1);

/** every free premium claim at once (card jade, VIP gifts, pass rewards, first-recharge gift); never spends jade */
export function claimAllPremium(s: GameState, now: number): string[] {
  const out: string[] = [];
  const take = (r: PResult<string[]>) => { if (r.ok) out.push(...r.value); };
  if (s.premium.firstGift === 1) take(claimFirstGift(s));
  if (cardsReady(s, now)) take(claimCards(s, now));
  for (let lv = 1; lv <= vipLevel(s); lv++) if (!s.premium.vipClaimed.includes(lv)) take(claimVip(s, lv));
  if (passReady(s)) take(claimPass(s));
  if (fundReady(s)) take(claimFund(s));
  if (spendReady(s)) take(claimSpend(s));
  if (freeReady(s, now)) take(claimDailyFree(s, now));
  return merge(out);
}

// ---------------------------------------------------------------- 天命令 (battle pass)
export const passLevel = (s: GameState) => Math.min(PASS.levels, Math.floor(s.premium.pass.xp / PASS.xpPer));
export function passReward(lv: number, prem: boolean): Grant {
  if (!prem) return lv % 5 === 0 ? { ticket: 3 } : lv % 2 ? { dew: 60 + lv * 12 } : { jade: 20 };
  return lv % 10 === 0 ? { ticket: 8, jade: 150 } : lv % 2 ? { jade: 50 } : { ticket: 2 };
}
export const describeGrant = (g: Grant) => [g.jade ? `仙玉 ${g.jade}` : "", g.ticket ? `天命符 ${g.ticket}` : "", g.dew ? `仙露 ${g.dew}` : "", g.gold ? `靈石 ${g.gold}` : ""].filter(Boolean).join("、");

/** XP for the pass (daily task points, 秘境 nodes, boss stages, arena fights) */
export function addPassXp(s: GameState, n: number): void {
  if (!s.premium || n <= 0) return;
  s.premium.pass.xp = Math.min(PASS.levels * PASS.xpPer + 999, s.premium.pass.xp + Math.floor(n));
}

/** claim every reached reward on both tracks (the premium track only when the pass is paid) */
export function claimPass(s: GameState): PResult<string[]> {
  const p = s.premium.pass, lv = passLevel(s);
  const lines: string[] = [];
  for (let i = 1; i <= lv; i++) {
    if (!p.free.includes(i)) { p.free.push(i); lines.push(...apply(s, passReward(i, false))); }
    if (p.paid && !p.prem.includes(i)) { p.prem.push(i); lines.push(...apply(s, passReward(i, true))); }
  }
  return lines.length ? ok(merge(lines)) : fail("沒有可領取的天命令獎勵");
}
export const passReady = (s: GameState) => {
  const p = s.premium.pass, lv = passLevel(s);
  for (let i = 1; i <= lv; i++) if (!p.free.includes(i) || (p.paid && !p.prem.includes(i))) return true;
  return false;
};
/** "仙玉 +20" ×3 → "仙玉 +60" */
function merge(lines: string[]): string[] {
  const sum = new Map<string, number>(); const other: string[] = [];
  for (const l of lines) { const m = /^(.+) \+(\d+)$/.exec(l); if (m) sum.set(m[1] as string, (sum.get(m[1] as string) ?? 0) + Number(m[2])); else other.push(l); }
  return [...[...sum].map(([k, v]) => `${k} +${v}`), ...other];
}

// ---------------------------------------------------------------- 限時禮包 triggers
/** fire any newly met offer triggers; returns the offers that just appeared */
export function checkOffers(s: GameState, now: number): Offer[] {
  const p = s.premium;
  const met: Record<string, boolean> = {
    o_boss: s.stage % 10 === 0 && s.stage > s.cleared && s.stage >= B.offerMinStage,
    o_stuck: p.loseStreak >= 3,
    o_gacha: s.gacha.sinceSSR >= 50,
    o_rift: s.rift.wins > 0,
    o_ch2: s.maxCleared >= 30,
  };
  const fresh: Offer[] = [];
  // ninth playtest: two gift offers by minute 3 read as a shop, not a game. None before `offerMinStage`, and one at a time:
  // a trigger met while another offer is still up waits (it is not marked seen) until that one is bought or gone
  if (s.maxCleared < B.offerMinStage || liveOffers(s, now).length > 0) return fresh;
  for (const o of OFFERS) {
    if (!met[o.id] || p.offerSeen.includes(o.id)) continue;
    p.offerSeen.push(o.id);
    p.offers.push({ id: o.id, until: now + OFFER_MS, bought: false });
    fresh.push(o);
    break;
  }
  return fresh;
}
export const liveOffers = (s: GameState, now: number) => s.premium.offers.filter((o) => !o.bought && o.until > now);

// ---------------------------------------------------------------- 仙玉 sinks
export function jadeToTicket(s: GameState, n: 1 | 10): PResult<string[]> {
  const cost = n === 10 ? JADE_COST.ticket10 : JADE_COST.ticket;
  if (s.premium.jade < cost) return fail("仙玉不足");
  s.premium.jade -= cost; s.ticket += n;
  return ok([`仙玉 −${cost}`, `天命符 +${n}`]);
}

/** buy or equip a cosmetic 宗門旗號 (no combat stats) */
export function selectWarBanner(s: GameState, id: string): PResult<string> {
  const b = WAR_BANNERS.find((x) => x.id === id);
  if (!b) return fail("沒有這款旗號");
  const owned = s.premium.warBanners ?? ["gold"];
  if (!owned.includes(id)) {
    if (s.premium.jade < b.cost) return fail(`需要仙玉 ${b.cost}`);
    s.premium.jade -= b.cost;
    owned.push(id);
    s.premium.warBanners = owned;
  }
  s.premium.warBanner = id;
  return ok(`已換上「${b.name}」`);
}

/** buy one more daily entry with jade */
export function buyExtra(s: GameState, kind: keyof typeof EXTRA, now: number): PResult<string> {
  rollPremium(s, now);
  const e = EXTRA[kind], b = s.premium.buys;
  if (b[kind] >= e.max) return fail("今日加購次數已滿");
  if (s.premium.jade < e.cost) return fail("仙玉不足");
  s.premium.jade -= e.cost; b[kind]++;
  return ok(`仙玉 −${e.cost}`);
}

// ---------------------------------------------------------------- 限定祈願 (rate-up banner)
export const BANNER = { ssr: 0.025, sr: 0.22, focusShare: 0.5, pity: 70, rotateDays: 3 } as const;
const SSRS = () => HEROES.filter((h) => h.rarity === "SSR");
/** the two featured SSRs this rotation (every 3 days) */
export function featured(now: number): string[] {
  const list = SSRS();
  const k = Math.floor(dayOf(now) / BANNER.rotateDays);
  const a = list[(k * 2) % list.length]!, b = list[(k * 2 + 1) % list.length]!;
  return [a.id, b.id];
}
export const bannerEndsIn = (now: number) => (Math.floor(dayOf(now) / BANNER.rotateDays) + 1) * BANNER.rotateDays * 86_400_000 - now;
export function setFocus(s: GameState, id: string, now: number): PResult<null> {
  if (!featured(now).includes(id)) return fail("這位神明不在本期 UP");
  s.premium.banner.focus = id;
  return ok(null);
}
export const focusOf = (s: GameState, now: number) => { const f = featured(now); return s.premium.banner.focus && f.includes(s.premium.banner.focus) ? s.premium.banner.focus : (f[0] as string); };

export interface BannerPull { heroId: string; rarity: "R" | "SR" | "SSR"; isNew: boolean; shards: number; focus: boolean; dew?: number }
export function bannerPull(s: GameState, count: 1 | 10, rng: Rng, now: number): PResult<BannerPull[]> {
  const cost = count === 10 ? JADE_COST.banner10 : JADE_COST.banner;
  if (s.premium.jade < cost) return fail("仙玉不足");
  s.premium.jade -= cost;
  track(s, "summon");
  const focus = focusOf(s, now);
  const bn = s.premium.banner;
  const out: BannerPull[] = [];
  for (let i = 0; i < count; i++) {
    bn.total++; bn.pity++;
    const roll = rng.next();
    let rarity: "R" | "SR" | "SSR" = roll < BANNER.ssr ? "SSR" : roll < BANNER.ssr + BANNER.sr ? "SR" : "R";
    // a ten-pull always holds at least one SR
    if (count === 10 && i === 9 && rarity === "R" && !out.some((o) => o.rarity !== "R")) rarity = "SR";
    let heroId: string;
    let isFocus = false;
    if (bn.pity >= BANNER.pity) { rarity = "SSR"; heroId = focus; isFocus = true; }
    else if (rarity === "SSR") { isFocus = rng.next() < BANNER.focusShare; heroId = isFocus ? focus : rng.pick(SSRS().filter((h) => h.id !== focus)).id; }
    else heroId = rng.pick(HEROES.filter((h) => h.rarity === rarity)).id;
    if (isFocus) bn.pity = 0;
    const owned = s.heroes[heroId];
    if (!owned) { s.heroes[heroId] = { level: 1, star: 0, rank: 0, shards: 0 }; out.push({ heroId, rarity, isNew: true, shards: 0, focus: isFocus }); }
    else { const sh = B.dupShards[rarity]; owned.shards += sh; const dew = convertOverflow(s, heroId); out.push({ heroId, rarity, isNew: false, shards: sh, focus: isFocus, ...(dew ? { dew } : {}) }); }
  }
  return ok(out);
}

// ---------------------------------------------------------------- save hygiene
export function normalizePremium(raw: unknown, now: number): PremiumState {
  const d = defaultPremium(now);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const today = dayOf(now);
  const n = (x: unknown, lo: number, hi: number, def: number) => { const v = typeof x === "number" && Number.isFinite(x) ? Math.floor(x) : def; return Math.min(hi, Math.max(lo, v)); };
  const ids = (x: unknown, ok: (v: unknown) => boolean) => (Array.isArray(x) ? [...new Set(x.filter(ok))] : []);
  const pass = (r.pass && typeof r.pass === "object" ? r.pass : {}) as Record<string, unknown>;
  const lvOk = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= PASS.levels;
  const ban = (r.banner && typeof r.banner === "object" ? r.banner : {}) as Record<string, unknown>;
  const buys = (r.buys && typeof r.buys === "object" ? r.buys : {}) as Record<string, unknown>;
  const fund = (r.fund && typeof r.fund === "object" ? r.fund : {}) as Record<string, unknown>;
  const deals = (r.deals && typeof r.deals === "object" ? r.deals : {}) as Record<string, unknown>;
  const p: PremiumState = {
    jade: n(r.jade, 0, 1e9, 0), paid: n(r.paid, 0, 1e9, 0),
    firstDouble: ids(r.firstDouble, (v) => PACKS.some((x) => x.id === v)) as string[],
    firstGift: n(r.firstGift, 0, 2, 0),
    monthUntil: n(r.monthUntil, -1, today + 400, -1), monthClaimDay: n(r.monthClaimDay, -1, today, -1),
    lifetime: r.lifetime === true, lifeClaimDay: n(r.lifeClaimDay, -1, today, -1),
    vipClaimed: ids(r.vipClaimed, (v) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v < VIP_AT.length) as number[],
    // every receipt is rebuilt field by field: the price always comes from the catalogue, never from the save
    receipts: Array.isArray(r.receipts) ? (r.receipts as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { pack?: unknown }).pack === "string" && priceOf((x as { pack: string }).pack) != null)
      .slice(0, 20).map((x) => ({ id: n(x.id, 1, 1e9, 1), pack: x.pack as string, nt: priceOf(x.pack as string) as number, at: n(x.at, 0, now, 0) })) : [],
    nextReceipt: n(r.nextReceipt, 1, 1e9, 1),
    offers: Array.isArray(r.offers) ? (r.offers as unknown[]).filter((x): x is PremiumState["offers"][number] => !!x && typeof x === "object" && OFFERS.some((o) => o.id === (x as { id?: unknown }).id) && typeof (x as { until?: unknown }).until === "number").map((o) => ({ id: o.id, until: Math.min(o.until, now + OFFER_MS), bought: o.bought === true })).filter((o, i, a) => a.findIndex((y) => y.id === o.id) === i) : [],
    offerSeen: ids(r.offerSeen, (v) => OFFERS.some((o) => o.id === v)) as string[],
    loseStreak: n(r.loseStreak, 0, 1000, 0),
    pass: { season: n(pass.season, 0, seasonOf(now), seasonOf(now)), xp: n(pass.xp, 0, PASS.levels * PASS.xpPer + 999, 0), paid: pass.paid === true, free: ids(pass.free, lvOk) as number[], prem: ids(pass.prem, lvOk) as number[] },
    banner: { focus: typeof ban.focus === "string" && heroById.has(ban.focus) ? ban.focus : null, pity: n(ban.pity, 0, BANNER.pity, 0), total: n(ban.total, 0, 1e9, 0) },
    buys: { day: n(buys.day, 0, today, today), rift: n(buys.rift, 0, EXTRA.rift.max, 0), wb: n(buys.wb, 0, EXTRA.wb.max, 0), quick: n(buys.quick, 0, EXTRA.quick.max, 0) },
    fund: { bought: fund.bought === true, claimed: fund.bought === true ? (ids(fund.claimed, (v) => FUND.tiers.some((t) => t.stage === v)) as number[]) : [] },
    deals: { day: n(deals.day, 0, today, today), bought: ids(deals.bought, (v) => DEALS.some((x) => x.id === v)) as string[], free: deals.free === true },
    spendClaimed: ids(r.spendClaimed, (v) => SPEND.some((t) => t.nt === v)) as number[],
    domainUntil: n(r.domainUntil, -1, today + 400, -1),
    warPassSeason: n(r.warPassSeason, 0, Math.floor(today / 3) + 2, 0),
    warBanner: typeof r.warBanner === "string" && WAR_BANNERS.some((b) => b.id === r.warBanner) ? r.warBanner : "gold",
    warBanners: [...new Set(["gold", ...(ids(r.warBanners, (v) => WAR_BANNERS.some((b) => b.id === v)) as string[])])],
  };
  p.spendClaimed = p.spendClaimed.filter((x) => x <= Math.max(p.paid, p.receipts.reduce((a, y) => a + (priceOf(y.pack) ?? 0), 0)));
  // a "paid" amount can never be below what the kept receipts prove, and VIP gifts above the level are dropped
  p.paid = Math.max(p.paid, p.receipts.reduce((a, x) => a + (priceOf(x.pack) ?? 0), 0));
  const lv = VIP_AT.reduce((a, t, i) => (p.paid >= t ? i : a), 0);
  p.vipClaimed = p.vipClaimed.filter((x) => x <= lv);
  p.pass.free = p.pass.free.filter((x) => x <= Math.floor(p.pass.xp / PASS.xpPer));
  p.pass.prem = p.pass.paid ? p.pass.prem.filter((x) => x <= Math.floor(p.pass.xp / PASS.xpPer)) : [];
  return p;
}
