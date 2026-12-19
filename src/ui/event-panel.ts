// 諸天盛典 UI 面板 — 封神之路（新手盛典＋自選 SSR）、天宮寶庫（4×4 翻牌尋寶）、天命星宿（4×4 連線賓果）、盛典兌換坊。
// Loaded lazily through ./panels so initial bundle stays lean.
import { heroById } from "../core/data";
import { fmtNum } from "../core/fmt";
import {
  BINGO_CELLS, BINGO_LINES, EVENT_SHOP, NEWCOMER_GOALS, NEWCOMER_SSR_CHOICES, NEWCOMER_SSR_NEED,
  bingoDesc, bingoNeed, bingoProgress, buyEventShop, canClaimNewcomerSsr, claimBingoCell, claimNewcomerGoal, claimNewcomerSsr,
  currentFestival, ensureEvents, festivalEndsIn, flipVaultTile, nextVaultFloor, vaultLayout,
} from "../core/modes/events";
import type { Session } from "../core/session";
import { heroArchetype } from "../core/talents";
import { art } from "./art";
import { shortName } from "./names";

export type EventSub = "newcomer" | "vault" | "bingo" | "shop";
const EV_SUBS: [EventSub, string][] = [
  ["newcomer", "封神之路"],
  ["vault", "天宮寶庫"],
  ["bingo", "天命星宿"],
  ["shop", "盛典兌換"],
];

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmtCountdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} 天 ${h} 時` : `${h} 時 ${m} 分`;
};

const PRIZE_ICON: Record<string, string> = {
  portal: "🚪", double: "⚡", ticket: "🎴", jade: "💎", dew: "💧", gold: "🪙", tokens: "🏮", gear: "⚔",
};

export interface EventPanelState { sub: EventSub }

export function renderEventPanel(se: Session, now: number, ps: EventPanelState): string {
  const s = se.state;
  const ev = ensureEvents(s, now);
  const fest = currentFestival(now);
  const ncReady = NEWCOMER_GOALS.some((g) => !ev.newcomerClaimed.includes(g.id) && g.progress(s) >= g.need) || canClaimNewcomerSsr(s, now);
  const bgReady = BINGO_CELLS.some((b) => !ev.bingoClaimed.includes(b.idx) && bingoProgress(s, b) >= bingoNeed(s, b));

  const banner = `<div class="card fest-banner">
    <div class="fest-top">
      <div><span class="fest-tag">輪替盛典・剩 ${fmtCountdown(festivalEndsIn(now))}</span><h3>🎉 ${esc(fest.name)}</h3></div>
      <div class="fest-cur"><span>🏮 靈幣 <b>${ev.tokens}</b></span><span>🗝 靈鑰 <b>${ev.keys}</b></span></div>
    </div>
    <div class="meta">${esc(fest.desc)}</div>
  </div>`;

  const pills = `<div class="pills">${EV_SUBS.map(([k, n]) => {
    const dot = (k === "newcomer" && ncReady) || (k === "vault" && ev.keys > 0) || (k === "bingo" && bgReady);
    return `<button class="pill ${ps.sub === k ? "on" : ""}" data-act="evsub" data-id="${k}">${n}${dot ? ' <i class="dot"></i>' : ""}</button>`;
  }).join("")}</div>`;

  const body = ps.sub === "newcomer"
    ? renderNewcomer(se, now)
    : ps.sub === "vault"
      ? renderVault(se, now)
      : ps.sub === "bingo"
        ? renderBingo(se, now)
        : renderShop(se, now);

  return banner + pills + body;
}

function renderNewcomer(se: Session, now: number): string {
  const s = se.state;
  const ev = ensureEvents(s, now);
  const doneN = ev.newcomerClaimed.length;
  const ssrReady = canClaimNewcomerSsr(s, now);

  const ssrBox = `<div class="card fest-ssr ${ssrReady ? "ready" : ""}">
    <h3>🎁 封神大禮・自選核心 SSR 神明匣</h3>
    <div class="meta">${ev.newcomerSsrClaimed
      ? "✅ 已領取封神大禮！願此神明助你橫掃諸天。"
      : `完成並領取任意 <b>${NEWCOMER_SSR_NEED}</b> 項里程碑即可自選 1 位流派核心 SSR（目前 <b>${Math.min(doneN, NEWCOMER_SSR_NEED)}/${NEWCOMER_SSR_NEED}</b>）。`}</div>
    ${!ev.newcomerSsrClaimed ? `<div class="ssr-pick-grid">${NEWCOMER_SSR_CHOICES.map((c) => {
      const d = heroById.get(c.id)!;
      const owned = !!s.heroes[c.id];
      const arch = heroArchetype(c.id);
      return `<div class="ssr-pick">
        <img src="${art("heroes", d.id)}" alt="${esc(d.name)}">
        <div class="ssr-pick-info">
          <b>${esc(shortName(d.name, 7))}</b>
          <span class="arch-chip" style="--ac:${arch.color}">${esc(c.tag)}</span>
          <small>${esc(c.pitch)}</small>
          <button class="small ${ssrReady ? "primary" : ""}" data-act="evssr" data-id="${c.id}" ${ssrReady ? "" : "disabled"}>${owned ? "選取 (+40碎片)" : "選取此 SSR"}</button>
        </div>
      </div>`;
    }).join("")}</div>` : ""}
  </div>`;

  const list = NEWCOMER_GOALS.map((g) => {
    const claimed = ev.newcomerClaimed.includes(g.id);
    const cur = Math.min(g.need, g.progress(s));
    const can = !claimed && cur >= g.need;
    const rw = [
      g.reward.gold ? `靈石 ${fmtNum(g.reward.gold)}` : "",
      g.reward.dew ? `仙露 ${fmtNum(g.reward.dew)}` : "",
      g.reward.ticket ? `天命符 ${g.reward.ticket}` : "",
      g.reward.jade ? `仙玉 ${g.reward.jade}` : "",
      g.reward.keys ? `靈鑰 ${g.reward.keys}` : "",
      g.reward.tokens ? `靈幣 ${g.reward.tokens}` : "",
    ].filter(Boolean).join("・");
    return `<div class="ev-goal ${claimed ? "done" : can ? "can" : ""}">
      <div class="ev-goal-body">
        <b>${esc(g.name)}</b> <small class="meta">${esc(g.desc)}（${cur}/${g.need}）</small>
        <div class="ev-rw">${rw}</div>
      </div>
      <button class="small ${can ? "primary" : ""}" data-act="evnc" data-id="${g.id}" ${can ? "" : "disabled"}>${claimed ? "已領" : can ? "領取" : "進行中"}</button>
    </div>`;
  }).join("");

  return ssrBox + `<div class="card"><h3>📜 封神之路里程碑（${doneN}/${NEWCOMER_GOALS.length}）</h3><div class="ev-goal-list">${list}</div></div>`;
}

function renderVault(se: Session, now: number): string {
  const s = se.state;
  const ev = ensureEvents(s, now);
  const layout = vaultLayout(ev.vaultFloor, ev.vaultSeed);
  const canNext = ev.vaultFoundPortal || ev.vaultOpened.length >= 16;

  const tiles = layout.map((c) => {
    const opened = ev.vaultOpened.includes(c.idx);
    return `<button class="vtile ${opened ? `open k-${c.kind}` : "closed"}" data-act="evflip" data-id="${c.idx}" ${opened || ev.keys <= 0 ? "disabled" : ""}>
      ${opened ? `<i>${PRIZE_ICON[c.kind] ?? "✦"}</i><small>${esc(c.label)}</small>` : `<b>?</b><small>翻牌</small>`}
    </button>`;
  }).join("");

  return `<div class="card">
    <div class="fest-top">
      <div><h3>🏛 天宮寶庫・第 ${ev.vaultFloor} 層</h3><div class="meta">每層藏有「金鑰傳送門」與「靈氣翻倍 ×2」；越深層獎勵倍率越高（目前 ×${(1 + (ev.vaultFloor - 1) * 0.15).toFixed(2)}）！</div></div>
      <div><span class="fest-key-pill">🗝 剩餘 ${ev.keys} 把</span></div>
    </div>
    ${ev.vaultDouble ? `<div class="ev-double-alert">⚡ 靈氣翻倍生效中！下一次翻開的寶庫獎勵將直接 ×2！</div>` : ""}
    <div class="vgrid">${tiles}</div>
    <div class="bar" style="margin-top:10px">
      <button class="${canNext ? "primary" : ""} grow" data-act="evnextfloor" ${canNext ? "" : "disabled"}>${canNext ? `🚪 前往第 ${ev.vaultFloor + 1} 層寶庫（獎勵升級）` : "找到「金鑰傳送門」後可跳往下一層"}</button>
    </div>
    <div class="meta" style="margin-top:6px">每日免費補給 3 把靈鑰（天宮開庫週 4 把），也可透過封神之路、魔潮無盡、奇遇抉擇與盛典兌換獲得。</div>
  </div>`;
}

function renderBingo(se: Session, now: number): string {
  const s = se.state;
  const ev = ensureEvents(s, now);
  const cells = BINGO_CELLS.map((c) => {
    const claimed = ev.bingoClaimed.includes(c.idx);
    const need = bingoNeed(s, c);
    const cur = Math.min(need, bingoProgress(s, c));
    const can = !claimed && cur >= need;
    const inLine = claimed && ev.bingoLines.some((li) => BINGO_LINES[li]?.includes(c.idx));
    return `<button class="bcell ${claimed ? "done" : can ? "can" : ""} ${inLine ? "lined" : ""}" data-act="evbingo" data-id="${c.idx}" ${can ? "" : "disabled"} title="${esc(bingoDesc(s, c))}">
      <b>${esc(c.name)}</b>
      <small>${claimed ? "✦ 已點亮" : `${cur}/${need}`}</small>
      <span>🏮${c.tokens}</span>
    </button>`;
  }).join("");

  return `<div class="card">
    <div class="fest-top">
      <div><h3>✨ 天命星宿・4×4 連線盤</h3><div class="meta">完成趣味戰術任務點亮星宿；每完成 1 條直線/對角線立刻獲得 <b>天命符 +1、仙玉 +25、盛典靈幣 +40</b>！</div></div>
      <div class="meta">已連線 <b>${ev.bingoLines.length}/10</b></div>
    </div>
    <div class="bgrid">${cells}</div>
    <div class="meta" style="margin-top:8px">${ev.bingoGrand ? "👑 本期全盤 16 星宿大獎已領取！" : `全盤 16 格點亮大獎：天命符 +5、仙玉 +150、寶庫靈鑰 +5（目前 ${ev.bingoClaimed.length}/16）`}</div>
  </div>`;
}

function renderShop(se: Session, now: number): string {
  const s = se.state;
  const ev = ensureEvents(s, now);
  const rows = EVENT_SHOP.map((it) => {
    const bought = ev.shopBought[it.id] ?? 0;
    const left = Math.max(0, it.limit - bought);
    const can = left > 0 && ev.tokens >= it.cost;
    return `<div class="ev-goal ${left === 0 ? "done" : can ? "can" : ""}">
      <div class="ev-goal-body">
        <b>${esc(it.name)}</b> <small class="meta">限購 ${left}/${it.limit}</small>
        <div class="meta">${esc(it.desc)}</div>
      </div>
      <button class="small ${can ? "primary" : ""}" data-act="evshop" data-id="${it.id}" ${can ? "" : "disabled"}>🏮 ${it.cost}</button>
    </div>`;
  }).join("");
  return `<div class="card"><h3>🏮 盛典兌換坊（目前持有 🏮 ${ev.tokens} 靈幣）</h3><div class="ev-goal-list">${rows}</div></div>`;
}

export interface EventHost {
  toast: (msg: string) => void;
  result: (title: string, lines: string[]) => void;
  afterAct: () => void;
}

export function eventAct(se: Session, now: number, ps: EventPanelState, act: string, id: string, host: EventHost): boolean {
  const s = se.state;
  switch (act) {
    case "evsub":
      ps.sub = (EV_SUBS.some(([k]) => k === id) ? id : "newcomer") as EventSub;
      return true;
    case "evnc": {
      const r = claimNewcomerGoal(s, now, id);
      if (!r.ok) host.toast(r.msg); else host.toast(r.value.join("・"));
      host.afterAct();
      return true;
    }
    case "evssr": {
      const r = claimNewcomerSsr(s, now, id);
      if (!r.ok) host.toast(r.msg); else host.result("🎁 封神大禮", r.value);
      host.afterAct();
      return true;
    }
    case "evflip": {
      const r = flipVaultTile(s, now, Number(id), se.rng);
      if (!r.ok) host.toast(r.msg); else host.toast(r.value.lines[0]!);
      host.afterAct();
      return true;
    }
    case "evnextfloor": {
      const r = nextVaultFloor(s, now);
      if (!r.ok) host.toast(r.msg); else host.toast(`🚪 已進入天宮寶庫第 ${r.value} 層！獎勵全面提升！`);
      host.afterAct();
      return true;
    }
    case "evbingo": {
      const r = claimBingoCell(s, now, Number(id));
      if (!r.ok) host.toast(r.msg);
      else if (r.value.length > 1) host.result("🌟 星宿連線大獎！", r.value);
      else host.toast(r.value[0]!);
      host.afterAct();
      return true;
    }
    case "evshop": {
      const r = buyEventShop(s, now, id, se.rng);
      if (!r.ok) host.toast(r.msg); else host.toast(r.value[0]!);
      host.afterAct();
      return true;
    }
    default:
      return false;
  }
}
