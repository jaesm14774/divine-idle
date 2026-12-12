// 商城: simulated top-up, cards and VIP, battle pass, rate-up banner, limited offers. Pure HTML builders plus one action handler.
import { heroById } from "../core/data";
import type { Session } from "../core/session";
import {
  BANNER, EXTRA, JADE_COST, LIFE, MONTH, OFFERS, PACKS, PASS, SIM_NOTICE, VIP_AT, bannerEndsIn, bannerPull, buyExtra, cardsReady, claimCards,
  claimAllPremium, claimFirstGift, claimPass, claimVip, describeGrant, extraBought, featured, focusOf, jadeToTicket, liveOffers, monthActive, passLevel, passReady,
  passReward, perks, purchase, setFocus, vipGift, vipLevel, type BannerPull,
  DAILY_FREE, DEALS, DPASS, FUND, SPEND, WAR_BANNERS, WPASS, claimDailyFree, claimFund, claimSpend, domainPassDays, freeReady, fundReady, selectWarBanner, spendReady,
} from "../core/premium";
import { runsLeft } from "../core/modes/rift";
import { VIP_PERKS } from "../core/vip";

export type MallSub = "top" | "fund" | "card" | "pass" | "banner" | "offer";
const SUBS: [MallSub, string][] = [["top", "儲值"], ["fund", "基金特惠"], ["card", "特權"], ["pass", "天命令"], ["banner", "限定祈願"], ["offer", "限時禮包"]];
export interface MallState { sub: MallSub }

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const art = (cat: string, id: string) => `./assets/${cat}/${id}.png`;
const DAY = 86_400_000;
const dayOf = (n: number) => Math.floor(n / DAY);
export const JADE_ICON = `<svg class="jade" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 8.5 16.8 20H7.2L4 8.5z" fill="#5ff0c8" stroke="#d9fff3" stroke-width="1.2"/><path d="M4 8.5h16M12 2 9 8.5l3 11.5 3-11.5z" fill="none" stroke="#1c8f74" stroke-width="1"/></svg>`;
const hm = (ms: number) => { const m = Math.max(0, Math.ceil(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} 小時 ${m % 60} 分` : `${m} 分`; };

/** red dot on the 商城 button: something free to claim, or a live offer */
export function mallDot(se: Session, now: number): boolean {
  const s = se.state;
  return s.premium.firstGift === 1 || cardsReady(s, now) || passReady(s) || liveOffers(s, now).length > 0 || fundReady(s) || spendReady(s) || freeReady(s, now)
    || VIP_AT.some((_, lv) => lv >= 1 && lv <= vipLevel(s) && !s.premium.vipClaimed.includes(lv));
}

export function renderMall(se: Session, now: number, ms: MallState): string {
  const s = se.state;
  const dots: Record<MallSub, boolean> = {
    top: s.premium.firstGift === 1, card: cardsReady(s, now) || VIP_AT.some((_, lv) => lv >= 1 && lv <= vipLevel(s) && !s.premium.vipClaimed.includes(lv)),
    pass: passReady(s), banner: false, offer: liveOffers(s, now).length > 0, fund: fundReady(s) || spendReady(s) || freeReady(s, now),
  };
  const head = `<div class="card mallhead"><div class="mh-l">${JADE_ICON}<b>${s.premium.jade.toLocaleString()}</b><span>仙玉</span></div>
    <div class="mh-r"><span class="vipb">VIP ${vipLevel(s)}</span><span class="meta">累計模擬儲值 NT$${s.premium.paid.toLocaleString()}</span></div>
    <div class="simnote">⚠ ${esc(SIM_NOTICE)}</div></div>`;
  const anyFree = dots.top || dots.card || dots.pass || dots.fund;
  const claimBar = `<div class="card"><div class="bar big1"><button class="gold grow" data-act="mallclaimall" ${anyFree ? "" : "disabled"}>⚡ 一鍵領取（免費禮、卡片、VIP、天命令、基金、累儲）</button></div></div>`;
  const pills = `<div class="pills">${SUBS.map(([k, n]) => `<button class="pill ${ms.sub === k ? "on" : ""}" data-act="mallsub" data-id="${k}">${n}${dots[k] ? ' <i class="dot"></i>' : ""}</button>`).join("")}</div>`;
  const body = { top: () => top(se, now), fund: () => fund(se, now), card: () => cards(se, now), pass: () => pass(se, now), banner: () => banner(se, now), offer: () => offers(se, now) }[ms.sub]();
  return head + claimBar + pills + body;
}

function top(se: Session, now: number): string {
  const s = se.state, p = s.premium;
  const first = p.firstGift === 2 ? "" : `<div class="card firstgift"><h3>首儲禮</h3><div class="meta">任意儲值一次：SSR 神明「${esc(heroById.get("h_chiyan")?.name ?? "")}」＋天命符 ×10＋仙露 ×500。</div>
    <div class="bar"><button class="gold grow" data-act="mallfirst" ${p.firstGift === 1 ? "" : "disabled"}>${p.firstGift === 1 ? "領取首儲禮" : "儲值任意金額後開放"}</button></div></div>`;
  const grid = PACKS.map((k) => {
    const dbl = !p.firstDouble.includes(k.id);
    return `<button class="pack" data-act="mallbuy" data-id="${k.id}">${k.tag ? `<em>${k.tag}</em>` : ""}${dbl ? `<u>首儲雙倍</u>` : ""}
      <div class="pj">${JADE_ICON}<b>${(k.jade * (dbl ? 2 : 1)).toLocaleString()}</b></div><div class="pn">${esc(k.name)}</div><div class="pp">NT$ ${k.nt}</div></button>`;
  }).join("");
  const sinks = `<div class="card"><h3>仙玉用途</h3>
    <div class="row2"><span>天命符 ×1</span><span class="meta">${JADE_COST.ticket} 仙玉</span><button class="small" data-act="malltk" data-id="1">兌換</button></div>
    <div class="row2"><span>天命符 ×10</span><span class="meta">${JADE_COST.ticket10} 仙玉（九折）</span><button class="small primary" data-act="malltk" data-id="10">兌換</button></div>
    <div class="row2"><span>秘境加次</span><span class="meta">${EXTRA.rift.cost} 仙玉・今日 ${extraBought(s, "rift", now)}/${EXTRA.rift.max}（剩 ${runsLeft(s, now)} 次）</span><button class="small" data-act="mallextra" data-id="rift">加購</button></div>
    <div class="row2"><span>世界王加次</span><span class="meta">${EXTRA.wb.cost} 仙玉・今日 ${extraBought(s, "wb", now)}/${EXTRA.wb.max}</span><button class="small" data-act="mallextra" data-id="wb">加購</button></div>
    <div class="row2"><span>快速巡遊加次</span><span class="meta">${EXTRA.quick.cost} 仙玉・今日 ${extraBought(s, "quick", now)}/${EXTRA.quick.max}</span><button class="small" data-act="mallextra" data-id="quick">加購</button></div>
    <div class="meta">仙玉也能從每日活躍度、秘境、天命令免費線慢慢累積，不儲值也能玩完所有內容。</div></div>`;
  const rec = p.receipts.length ? `<div class="card"><h3>模擬收據（最近 ${p.receipts.length} 筆）</h3>${p.receipts.slice(0, 6).map((r) => `<div class="row2"><span>#${Number(r.id) | 0} ${esc(nameOf(r.pack))}</span><span class="meta">NT$ ${Number(r.nt) | 0}</span><span class="meta">${new Date(r.at).toLocaleString()}</span></div>`).join("")}</div>` : "";
  return first + `<div class="packs">${grid}</div>` + sinks + rec;
}
function nameOf(id: string): string {
  if (id === FUND.id) return FUND.name;
  if (id === DPASS.id) return DPASS.name;
  if (id === WPASS.id) return WPASS.name;
  const dl = DEALS.find((x) => x.id === id); if (dl) return dl.name;
  return PACKS.find((x) => x.id === id)?.name ?? (id === MONTH.id ? MONTH.name : id === LIFE.id ? LIFE.name : id === PASS.id ? PASS.name : OFFERS.find((o) => o.id === id)?.name ?? id);
}

/** 基金特惠: daily free gift + three daily deals, the growth fund, cumulative-spend gifts and the 洞天令 */
function fund(se: Session, now: number): string {
  const s = se.state, p = s.premium;
  const bought = (id: string) => p.deals.day >= dayOf(now) && p.deals.bought.includes(id);
  const daily = `<div class="card"><h3>每日特惠　<small class="meta">每天 UTC 0 點（台灣 08:00）重置</small></h3>
    <div class="bar"><button class="gold grow" data-act="mallfree" ${freeReady(s, now) ? "" : "disabled"}>${freeReady(s, now) ? `領取今日免費禮（仙玉 ${DAILY_FREE.jade}＋${DAILY_FREE.goldMin} 分鐘靈石）` : "今日免費禮已領取"}</button></div>
    <div class="deals">${DEALS.map((d) => `<button class="deal" data-act="mallbuy" data-id="${d.id}" ${bought(d.id) ? "disabled" : ""}><b>${esc(d.name)}</b><small>仙玉 ${d.jade}<br>天命符 ${d.ticket}<br>${d.goldMin} 分鐘靈石</small><span class="pp">${bought(d.id) ? "已購買" : `NT$ ${d.nt}`}</span></button>`).join("")}</div></div>`;
  const total = FUND.tiers.reduce((a, t) => a + t.jade, 0);
  const frows = FUND.tiers.map((t) => {
    const reach = s.maxCleared >= t.stage, got = p.fund.claimed.includes(t.stage);
    return `<div class="fundrow ${reach ? "got" : ""}"><span><b>通關第 ${t.stage} 關</b></span><span class="meta">仙玉 ${t.jade}</span><span class="${got ? "tick" : "meta"}">${got ? "✔ 已領" : !p.fund.bought ? "🔒" : reach ? "可領取" : `還差 ${t.stage - s.maxCleared} 關`}</span></div>`;
  }).join("");
  const fundCard = `<div class="card"><h3>${FUND.name}　<small class="meta">NT$ ${FUND.nt}・總計 ${total.toLocaleString()} 仙玉</small></h3>
    <div class="meta">買一次，主線每到一個里程領一次，不會過期。買之前已達成的里程也能立刻領。目前最高第 ${s.maxCleared} 關。</div>${frows}
    <div class="bar">${p.fund.bought ? `<button class="gold grow" data-act="mallfund" ${fundReady(s) ? "" : "disabled"}>領取已達成的里程</button>` : `<button class="primary grow" data-act="mallbuy" data-id="${FUND.id}">購買成長基金（NT$ ${FUND.nt}）</button>`}</div></div>`;
  const srows = SPEND.map((t) => {
    const reach = p.paid >= t.nt, got = p.spendClaimed.includes(t.nt);
    return `<div class="fundrow ${reach ? "got" : ""}"><span><b>累計 NT$ ${t.nt.toLocaleString()}</b></span><span class="meta">仙玉 ${t.jade}・天命符 ${t.ticket}</span><span class="${got ? "tick" : "meta"}">${got ? "✔ 已領" : reach ? "可領取" : `還差 NT$ ${(t.nt - p.paid).toLocaleString()}`}</span></div>`;
  }).join("");
  const spend = `<div class="card"><h3>累積儲值獎勵　<small class="meta">目前累計 NT$ ${p.paid.toLocaleString()}（模擬）</small></h3>${srows}
    <div class="bar"><button class="gold grow" data-act="mallspend" ${spendReady(s) ? "" : "disabled"}>領取已達成的門檻</button></div></div>`;
  const dleft = domainPassDays(s, now);
  const dpass = `<div class="card vcard"><h3>${DPASS.name}　<small>NT$ ${DPASS.nt}</small></h3>
    <div class="meta">立得 ${DPASS.now} 仙玉；${DPASS.days} 天內洞天福地：靈童 +1（威懾 1 的人手）、護山陣每天 +1、搶奪每天 +2。${dleft ? `<b>剩 ${dleft} 天</b>` : ""}</div>
    <div class="meta">鄰居是本機模擬，不是真人。論道（禁選對決）與巔峰論劍的勝負不受任何儲值影響。</div>
    <div class="bar"><button class="primary grow" data-act="mallbuy" data-id="${DPASS.id}">${dleft ? "續購 30 天" : "購買"}</button></div></div>`;
  const curWs = Math.floor(dayOf(now) / 3) + 1;
  const wpOn = (p.warPassSeason ?? 0) === curWs;
  const wpass = `<div class="card vcard"><h3>${WPASS.name}　<small>NT$ ${WPASS.nt} / 季</small></h3>
    <div class="meta">立得 ${WPASS.now} 仙玉；本季三界爭鋒結算獎勵 +50%、每日斥候令 +1（只加情報次數與獎勵，不加任何戰隊戰力）。</div>
    <div class="bar">${wpOn ? '<span class="tick grow">✔ 本季已開啟</span>' : `<button class="gold grow" data-act="mallbuy" data-id="${WPASS.id}">開啟第 ${curWs} 季爭鋒戰令</button>`}</div></div>`;
  const ownedB = p.warBanners ?? ["gold"];
  const curB = p.warBanner ?? "gold";
  const banners = `<div class="card"><h3>宗門旗號（純外觀收藏・無戰力加成）</h3>
    <div class="meta">用於三界爭鋒地圖上標示你佔領的據點顏色。</div>
    <div class="bar">${WAR_BANNERS.map((b) => {
      const own = ownedB.includes(b.id), eq = curB === b.id;
      return `<button class="small ${eq ? "on" : ""}" style="border-color:${b.color}" data-act="mallbanner" data-id="${b.id}">${b.name}${eq ? " ✔" : own ? "" : ` (${b.cost}玉)`}</button>`;
    }).join("")}</div></div>`;
  return daily + fundCard + spend + dpass + wpass + banners;
}

function cards(se: Session, now: number): string {
  const s = se.state, p = s.premium, lv = vipLevel(s), pk = perks(s);
  const mLeft = monthActive(s, now) ? p.monthUntil - dayOf(now) + 1 : 0;
  const card = (title: string, body: string, btn: string) => `<div class="card vcard"><h3>${title}</h3><div class="meta">${body}</div><div class="bar">${btn}</div></div>`;
  const m = card(`${MONTH.name}　<small>NT$ ${MONTH.nt}</small>`, `立得 ${MONTH.now} 仙玉，之後 ${MONTH.days} 天每天 ${MONTH.daily} 仙玉（共 ${MONTH.now + MONTH.daily * MONTH.days}）。${mLeft ? `<b>剩 ${mLeft} 天</b>` : ""}`,
    `<button class="primary grow" data-act="mallbuy" data-id="${MONTH.id}">${mLeft ? "續購 30 天" : "購買"}</button>`);
  const l = card(`${LIFE.name}　<small>NT$ ${LIFE.nt}</small>`, `立得 ${LIFE.now} 仙玉、每天 ${LIFE.daily} 仙玉；永久：離線上限 +2 小時、快速巡遊 +1 次、提前開啟 ×4 速（通關第 20 關亦免費開放 ×4 速）。`,
    p.lifetime ? `<span class="tick grow">✔ 已擁有</span>` : `<button class="gold grow" data-act="mallbuy" data-id="${LIFE.id}">購買</button>`);
  const claim = `<div class="card"><div class="bar"><button class="gold grow" data-act="mallcards" ${cardsReady(s, now) ? "" : "disabled"}>領取今日卡片仙玉</button></div></div>`;
  const perkText = (i: number) => {
    const a: string[] = [];
    const prev = i > 0 ? vipPerkRow(i - 1) : null, cur = vipPerkRow(i);
    if (cur.offline !== prev?.offline) a.push(`離線 +${cur.offline}h`);
    if (cur.quick !== prev?.quick) a.push(`巡遊 +${cur.quick}`);
    if (cur.speed4 && !prev?.speed4) a.push("戰鬥 ×4 速");
    if (cur.rift !== prev?.rift) a.push(`秘境 +${cur.rift}`);
    if (cur.wb !== prev?.wb) a.push(`世界王 +${cur.wb}`);
    return a.join("・") || "—";
  };
  const rows = VIP_AT.map((t, i) => i === 0 ? "" : `<div class="row2 ${i <= lv ? "got" : ""}"><span><b>VIP ${i}</b> <small class="meta">NT$${t.toLocaleString()}</small></span><span class="meta">${perkText(i)}｜禮：${describeGrant(vipGift(i))}</span>
    ${i <= lv ? (p.vipClaimed.includes(i) ? `<span class="tick">✔</span>` : `<button class="small gold" data-act="mallvip" data-id="${i}">領取</button>`) : `<span class="meta">未達</span>`}</div>`).join("");
  const now_ = `<div class="meta">目前特權：離線 +${pk.offline} 小時、巡遊 +${pk.quick} 次、秘境 +${pk.rift} 次、世界王 +${pk.wb} 次${pk.speed4 ? "、戰鬥 ×4 速" : ""}</div>`;
  return m + l + claim + `<div class="card"><h3>VIP 特權（依累計模擬儲值）</h3>${now_}${rows}</div>`;
}
const vipPerkRow = (i: number) => VIP_PERKS[i]!;

function pass(se: Session, now: number): string {
  const s = se.state, p = s.premium.pass, lv = passLevel(s);
  const seasonEnd = (p.season + 1) * PASS.seasonDays * DAY - now;
  const xpIn = s.premium.pass.xp - lv * PASS.xpPer;
  const head = `<div class="card"><h3>天命令・第 ${p.season} 季　<small class="meta">剩 ${Math.ceil(seasonEnd / DAY)} 天</small></h3>
    <div class="meta">完成每日任務（任務點數＝經驗）、秘境節點 +15、Boss 關 +10。每級 ${PASS.xpPer} 經驗，共 ${PASS.levels} 級。</div>
    <div class="pbar"><i style="width:${lv >= PASS.levels ? 100 : (xpIn / PASS.xpPer) * 100}%"></i><span>Lv ${lv}${lv < PASS.levels ? `　${xpIn}/${PASS.xpPer}` : "（滿）"}</span></div>
    <div class="bar"><button class="gold grow" data-act="mallpass" ${passReady(s) ? "" : "disabled"}>⚡ 一鍵領取</button>${p.paid ? `<span class="tick">✔ 已進階</span>` : `<button class="primary grow" data-act="mallbuy" data-id="${PASS.id}">開啟進階（NT$ ${PASS.nt}）</button>`}</div></div>`;
  const rows: string[] = [];
  for (let i = 1; i <= PASS.levels; i++) {
    const got = i <= lv;
    const f = p.free.includes(i), pr = p.prem.includes(i);
    rows.push(`<div class="prow ${got ? "got" : ""}"><span class="plv">${i}</span><span class="pf ${f ? "done" : ""}">${describeGrant(passReward(i, false))}</span><span class="pp ${p.paid ? "" : "lock"} ${pr ? "done" : ""}">${p.paid ? "" : "🔒 "}${describeGrant(passReward(i, true))}</span></div>`);
  }
  return head + `<div class="card"><div class="prow ph"><span class="plv">級</span><span class="pf">免費</span><span class="pp">進階</span></div>${rows.join("")}</div>`;
}

let lastPulls: BannerPull[] = [];
function banner(se: Session, now: number): string {
  const s = se.state, f = featured(now), focus = focusOf(s, now), bn = s.premium.banner;
  const card = (id: string) => {
    const d = heroById.get(id)!;
    return `<button class="bfeat ${id === focus ? "on" : ""}" data-act="mallfocus" data-id="${id}"><img src="${art("heroes", id)}" alt="${esc(d.name)}"><b>${esc(d.name)}</b><small>${esc(d.title)}</small>${id === focus ? "<em>定軌中</em>" : "<em class='off'>點選定軌</em>"}</button>`;
  };
  const res = lastPulls.length ? `<div class="card"><h3>本次結果</h3><div class="pullres">${lastPulls.map((r) => `<div class="pr r-${r.rarity} ${r.focus ? "focus" : ""}"><img src="${art("heroes", r.heroId)}" alt=""><span>${r.rarity}${r.focus ? "★" : ""}</span><small>${r.isNew ? "NEW" : `碎片+${r.shards}`}</small></div>`).join("")}</div></div>` : "";
  return `<div class="card"><h3>限定祈願・雙神降臨　<small class="meta">剩 ${hm(bannerEndsIn(now))}</small></h3>
    <div class="bfeats">${card(f[0]!)}${card(f[1]!)}</div>
    <div class="meta">SSR ${(BANNER.ssr * 100).toFixed(1)}%，出 SSR 時 ${BANNER.focusShare * 100}% 是定軌神明；${BANNER.pity} 抽內必得定軌神明（目前 ${bn.pity}/${BANNER.pity}）。每 ${BANNER.rotateDays} 天換一組。十連必有 SR 以上。</div>
    <div class="bar"><button class="primary grow" data-act="mallpull" data-id="1">單抽（${JADE_COST.banner} ${JADE_ICON}）</button><button class="gold grow" data-act="mallpull" data-id="10">十連（${JADE_COST.banner10} ${JADE_ICON}）</button></div></div>` + res;
}

function offers(se: Session, now: number): string {
  const s = se.state, live = liveOffers(s, now);
  const list = live.map((o) => {
    const d = OFFERS.find((x) => x.id === o.id)!;
    const val = [d.jade ? `仙玉 ${d.jade}` : "", d.ticket ? `天命符 ${d.ticket}` : "", d.dew ? `仙露 ${d.dew}` : "", d.goldMin ? `靈石 ${d.goldMin} 分鐘收益` : ""].filter(Boolean).join("、");
    return `<div class="card offer"><h3>${esc(d.name)}　<small class="meta">剩 ${hm(o.until - now)}</small></h3><div class="meta">觸發：${esc(d.why)}</div><div class="meta">內容：${val}</div>
      <div class="bar"><button class="gold grow" data-act="mallbuy" data-id="${d.id}">NT$ ${d.nt} 購買</button></div></div>`;
  }).join("");
  const seen = s.premium.offerSeen.length;
  return (list || `<div class="card"><div class="meta">目前沒有限時禮包。特定時刻（第一次遇到章節魔王、連敗 3 次、50 抽未出 SSR、首次擊敗秘境之主、通關第一章）會出現 1 小時的禮包。</div></div>`)
    + `<div class="card"><div class="meta">已觸發過 ${seen}/${OFFERS.length} 種禮包（每種只出現一次）。</div></div>`;
}

export interface MallCtx { se: Session; now: number; ms: MallState; toast: (m: string) => void; result: (title: string, lines: string[]) => void; rerender: () => void }
export function mallAct(act: string, id: string, c: MallCtx): boolean {
  const s = c.se.state;
  const done = (r: { ok: true; value: unknown } | { ok: false; msg: string }, title?: string) => {
    if (!r.ok) c.toast(r.msg);
    else if (title) c.result(title, Array.isArray(r.value) ? (r.value as string[]) : typeof r.value === "string" ? [r.value] : []);
    c.se.save(); c.rerender();
  };
  switch (act) {
    case "mallsub": c.ms.sub = id as MallSub; c.rerender(); return true;
    case "mallbuy": {
      const r = purchase(s, id, c.now);
      if (!r.ok) { c.toast(r.msg); c.rerender(); return true; }
      c.result(`模擬購買成功：${nameOf(id)}`, [`收據 #${r.value.receipt}（本機模擬，未扣款）`, ...r.value.lines]);
      c.se.save(); c.rerender(); return true;
    }
    case "mallclaimall": { const l = claimAllPremium(s, c.now); if (!l.length) c.toast("沒有可領取的獎勵"); else c.result("一鍵領取", l); c.se.save(); c.rerender(); return true; }
    case "mallfirst": done(claimFirstGift(s), "首儲禮"); return true;
    case "mallfree": done(claimDailyFree(s, c.now), "今日免費禮"); return true;
    case "mallfund": done(claimFund(s), "成長基金"); return true;
    case "mallspend": done(claimSpend(s), "累積儲值獎勵"); return true;
    case "mallbanner": { const r = selectWarBanner(s, id); if (!r.ok) c.toast(r.msg); else c.toast(r.value); c.se.save(); c.rerender(); return true; }
    case "mallcards": done(claimCards(s, c.now), "卡片獎勵"); return true;
    case "mallvip": done(claimVip(s, Number(id)), `VIP ${id} 禮包`); return true;
    case "mallpass": done(claimPass(s), "天命令獎勵"); return true;
    case "malltk": done(jadeToTicket(s, id === "10" ? 10 : 1), "兌換成功"); return true;
    case "mallextra": { const r = buyExtra(s, id as "rift" | "wb" | "quick", c.now); if (r.ok) c.toast(`加購成功（${r.value}）`); done(r); return true; }
    case "mallfocus": done(setFocus(s, id, c.now)); return true;
    case "mallpull": {
      const r = bannerPull(s, id === "10" ? 10 : 1, c.se.rng, c.now);
      if (!r.ok) { c.toast(r.msg); c.rerender(); return true; }
      lastPulls = r.value;
      const ssr = r.value.filter((x) => x.rarity === "SSR");
      if (ssr.length) c.toast(`★ 獲得 SSR：${ssr.map((x) => heroById.get(x.heroId)?.name).join("、")}`);
      c.se.save(); c.rerender(); return true;
    }
    default: return false;
  }
}
